import { useEffect, useRef, useState } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import DriverClient from "../services/driverClient";
import { useTest } from "../contexts/TestContext";
import { useFormOptions } from "./FormOptionContext";
import { createTest } from "../services/api";
import { storeVideo } from "../services/videoStorageService";

interface FormData {
  scientist?: string;
  testId?: string;
  volume?: string;
  days?: string;
  dilution?: string;
}

const CameraView = () => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const driverClientRef = useRef<DriverClient | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const streamInitializedRef = useRef<boolean>(false);
  const animationFrameIdRef = useRef<number | null>(null);
  const recordingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const navigate = useNavigate();
  const location = useLocation();
  const formData = (location.state as FormData) || {};
  const { setTestActive } = useTest();
  const { selectedOptions } = useFormOptions();

  // Performance optimization refs
  const canvasContextRef = useRef<CanvasRenderingContext2D | null>(null);
  const isProcessingFrameRef = useRef(false);
  const lastFrameTimeRef = useRef(0);
  const pendingFrameRef = useRef<ImageBitmap | null>(null);
  const isRecordingRef = useRef(false);
  
  // FPS constants
  const TARGET_FPS = 30; // For display
  const RECORDING_FPS = 15; // Lower FPS when recording to reduce load
  const FRAME_INTERVAL = 1000 / TARGET_FPS;
  const RECORDING_FRAME_INTERVAL = 1000 / RECORDING_FPS;

  const [isRecording, setIsRecording] = useState(false);
  const [uploadStatus, setUploadStatus] = useState<string>("");
  const [showPreview, setShowPreview] = useState(false);
  const [recordedBlob, setRecordedBlob] = useState<Blob | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string>("");
  const [recordedCount, setRecordedCount] = useState(0);
  const [showRecordAnotherPrompt, setShowRecordAnotherPrompt] = useState(false);
  const [showFinalPreview, setShowFinalPreview] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string>("");
  const [acceptedVideos, setAcceptedVideos] = useState<Blob[]>([]);
  const [connectionError, setConnectionError] = useState<string>("");
  const [isConnecting, setIsConnecting] = useState(true);
  const [isConnected, setIsConnected] = useState(false);
  const [comments, setComments] = useState<string>("");
  
  // View count constants
  const MAX_VIEWS = 10;
  const MIN_VIEWS_PLAIN_SAMPLE = 2;
  
  // Check if Plain Sample is selected (default to Plain Sample when nothing is selected)
  const isPlainSample = selectedOptions.length === 0 || selectedOptions.includes("Plain Sample");
  const minViews = isPlainSample ? MIN_VIEWS_PLAIN_SAMPLE : 0;

  const connectToDriver = async () => {
    if (!driverClientRef.current) {
      const driverClient = new DriverClient();
      driverClientRef.current = driverClient;
    }

    setIsConnecting(true);
    setConnectionError("");

    try {
      // Connect to driver server - allow launching app if needed and use longer timeout
      // This handles cases where driver needs to start or previous connection is closing
      await driverClientRef.current.connect(10000, true);
      
      // Check if component is still mounted and client is still the same
      if (driverClientRef.current) {
        // Verify socket is actually connected before proceeding
        if (!driverClientRef.current.isConnected()) {
          throw new Error("Socket connection not established");
        }

        // Start camera feed
        await driverClientRef.current.startCamera();
        
        setIsConnected(true);
        setIsConnecting(false);

        // Reset stream initialization flag
        streamInitializedRef.current = false;

        // Set up frame callback to draw frames to canvas with performance optimizations
        // Allow canvas updates even when video element isn't visible (e.g., during preview)
        driverClientRef.current.onFrame((bitmap) => {
          // Only require canvas and driver - videoRef is optional (might be hidden during preview)
          if (!bitmap || !canvasRef.current || !driverClientRef.current) {
            // Close bitmap if we can't use it - simplified error handling
            try {
              bitmap?.close();
            } catch {}
            return;
          }

          const now = performance.now(); // Use performance.now() for better accuracy
          const frameInterval = isRecordingRef.current ? RECORDING_FRAME_INTERVAL : FRAME_INTERVAL;
          
          // Throttle frames - only process if enough time has passed
          if (now - lastFrameTimeRef.current < frameInterval) {
            // Drop this frame to prevent queue buildup
            try {
              bitmap.close();
            } catch {}
            return;
          }

          // Close pending frame immediately (don't wait for async processing)
          const previousPending = pendingFrameRef.current;
          pendingFrameRef.current = bitmap;
          try {
            previousPending?.close();
          } catch {}

          // Process immediately if not already processing
          if (!isProcessingFrameRef.current) {
            isProcessingFrameRef.current = true;
            lastFrameTimeRef.current = now;
            
            // Single requestAnimationFrame - process immediately
            requestAnimationFrame(() => {
              const frameToProcess = pendingFrameRef.current;
              pendingFrameRef.current = null;
              isProcessingFrameRef.current = false;

              if (!frameToProcess || !canvasRef.current) {
                try {
                  frameToProcess?.close();
                } catch {}
                return;
              }

              const canvas = canvasRef.current;
              let ctx = canvasContextRef.current;
              
              // Cache context - only create once
              if (!ctx) {
                const context = canvas.getContext("2d", {
                  alpha: false,
                  desynchronized: true,
                  willReadFrequently: false,
                  imageSmoothingEnabled: false, // Disable smoothing for performance
                });
                if (context) {
                  ctx = context as CanvasRenderingContext2D;
                  canvasContextRef.current = ctx;
                }
              }

              if (!ctx) {
                try {
                  frameToProcess.close();
                } catch {}
                return;
              }

              // Only resize when size changes
              if (canvas.width !== frameToProcess.width || canvas.height !== frameToProcess.height) {
                canvas.width = frameToProcess.width;
                canvas.height = frameToProcess.height;
              }

              // Draw directly - no try/catch overhead in hot path
              ctx.drawImage(frameToProcess, 0, 0);
              try {
                frameToProcess.close();
              } catch {} // Close immediately after draw

              // Stream initialization - only check once, do it synchronously if possible
              // Only initialize stream if video element is available (not hidden during preview)
              if (!streamInitializedRef.current && videoRef.current) {
                const fps = isRecordingRef.current ? RECORDING_FPS : TARGET_FPS;
                streamRef.current = canvas.captureStream(fps);
                videoRef.current.srcObject = streamRef.current;
                videoRef.current.play().catch(() => {});
                streamInitializedRef.current = true;
              }
            });
          }
        });

        // Start receiving frames
        driverClientRef.current.startCameraFeed();
      }
    } catch (e) {
      // Only update state if component is still mounted and this is still the current client
      if (driverClientRef.current) {
        console.error("Error connecting to driver:", e);
        const errorMessage = e instanceof Error ? e.message : "Unknown error";
        setConnectionError(
          `Failed to connect to driver server. ${errorMessage}. Please ensure the driver application is running.`
        );
        setIsConnected(false);
        setIsConnecting(false);
      }
    }
  };

  useEffect(() => {
    const driverClient = new DriverClient();
    const currentClient = driverClient;
    driverClientRef.current = driverClient;

    // Add a small delay before connecting to allow navigation to complete
    // and any previous connections to fully close
    const connectTimer = setTimeout(() => {
      connectToDriver();
    }, 200);

    return () => {
      // Clear connection timer if component unmounts before connecting
      clearTimeout(connectTimer);
      
      // Cancel any pending animation frames
      if (animationFrameIdRef.current !== null) {
        cancelAnimationFrame(animationFrameIdRef.current);
        animationFrameIdRef.current = null;
      }

      // Clear any pending recording timeout
      if (recordingTimeoutRef.current) {
        clearTimeout(recordingTimeoutRef.current);
        recordingTimeoutRef.current = null;
      }

      // Only clean up if this is still the current client (not replaced by Strict Mode)
      if (driverClientRef.current === currentClient) {
        // Clean up video stream if it exists
        if (streamRef.current) {
          streamRef.current.getTracks().forEach((track) => track.stop());
          streamRef.current = null;
        }
        if (videoRef.current && videoRef.current.srcObject) {
          const stream = videoRef.current.srcObject as MediaStream;
          stream.getTracks().forEach((track) => track.stop());
          videoRef.current.srcObject = null;
        }

        // Clean up pending frame
        if (pendingFrameRef.current) {
          try {
            pendingFrameRef.current.close();
          } catch (e) {
            // Ignore if already closed
          }
          pendingFrameRef.current = null;
        }

        // Reset performance refs
        canvasContextRef.current = null;
        isProcessingFrameRef.current = false;
        lastFrameTimeRef.current = 0;

        // Reset stream initialization flag
        streamInitializedRef.current = false;

        // Always clean up the client if it's still the current one
        if (driverClientRef.current === currentClient) {
          try {
            driverClientRef.current.stopCameraFeed();
            driverClientRef.current.disconnect();
          } catch (error) {
            // Ignore errors during cleanup in Strict Mode
            console.warn("Cleanup error (may be due to React Strict Mode):", error);
          }

          // Clear reference only if it's still this client
          if (driverClientRef.current === currentClient) {
            driverClientRef.current = null;
          }
        }
      }
    };
  }, []); // Only run once on mount - navigate is stable and doesn't need to be a dependency

  // Monitor and maintain stream to prevent black screen - optimized for performance
  useEffect(() => {
    if (!isConnected || showPreview || showFinalPreview) return;

    let lastCheckTime = 0;
    const MIN_CHECK_INTERVAL = 50; // Minimum 50ms between checks (20 checks/sec max)
    
    const checkStream = () => {
      const now = performance.now();
      if (now - lastCheckTime < MIN_CHECK_INTERVAL) return;
      lastCheckTime = now;
      
      if (!videoRef.current || !canvasRef.current) return;
      
      const currentStream = videoRef.current.srcObject as MediaStream | null;
      
      // Quick check - avoid expensive operations if stream is valid
      if (currentStream) {
        const tracks = currentStream.getTracks();
        if (tracks.length > 0) {
          // Only check first track - if it's live, stream is good
          if (tracks[0].readyState === 'live') {
            // Stream is good, just ensure it's playing
            if (videoRef.current.paused) {
              videoRef.current.play().catch(() => {});
            }
            return; // Early exit - no need to recreate
          }
        }
      }
      
      // Only recreate if absolutely necessary
      const expectedFPS = isRecordingRef.current ? RECORDING_FPS : TARGET_FPS;
      const oldStream = streamRef.current;
      const newStream = canvasRef.current.captureStream(expectedFPS);
      
      videoRef.current.srcObject = newStream;
      streamRef.current = newStream;
      streamInitializedRef.current = true;
      
      // Wait for video element to process new stream before playing
      requestAnimationFrame(() => {
        if (videoRef.current && videoRef.current.srcObject === newStream) {
          videoRef.current.play().catch((error) => {
            // Only log if it's not an AbortError (expected when stream is switched)
            if (error.name !== 'AbortError') {
              // Silently ignore AbortError in stream monitor
            }
          });
        }
      });
      
      // Cleanup old stream asynchronously
      if (oldStream && oldStream !== newStream) {
        oldStream.getTracks().forEach(track => {
          if (track.readyState !== 'ended') track.stop();
        });
      }
    };

    // Adaptive interval - less frequent when stable (reduced from 10ms to 100ms when recording)
    const baseInterval = isRecording ? 100 : 500;
    const intervalId = setInterval(checkStream, baseInterval);
    
    // Initial check
    checkStream();
    
    return () => clearInterval(intervalId);
  }, [isConnected, showPreview, showFinalPreview, isRecording]);

  const handleRetryConnection = async () => {
    if (!driverClientRef.current) {
      const driverClient = new DriverClient();
      driverClientRef.current = driverClient;
    }

    setIsConnecting(true);
    setConnectionError("");

    try {
      // Launch driver app (from user gesture - button click)
      driverClientRef.current.launchDriverApp();
      
      // Wait for app to start server
      await new Promise(resolve => setTimeout(resolve, 4000));
      
      // Try to connect
      await driverClientRef.current.connect(5000, true);
      
      // Start camera feed
      await driverClientRef.current.startCamera();
      
      setIsConnected(true);
      setIsConnecting(false);

      // Reset stream initialization flag
      streamInitializedRef.current = false;

      // Set up frame callback with performance optimizations
      // Allow canvas updates even when video element isn't visible (e.g., during preview)
      driverClientRef.current.onFrame((bitmap) => {
        // Only require canvas and driver - videoRef is optional (might be hidden during preview)
        if (!bitmap || !canvasRef.current || !driverClientRef.current) {
          // Close bitmap if we can't use it - simplified error handling
          try {
            bitmap?.close();
          } catch {}
          return;
        }

        const now = performance.now(); // Use performance.now() for better accuracy
        const frameInterval = isRecordingRef.current ? RECORDING_FRAME_INTERVAL : FRAME_INTERVAL;
        
        // Throttle frames - only process if enough time has passed
        if (now - lastFrameTimeRef.current < frameInterval) {
          // Drop this frame to prevent queue buildup
          try {
            bitmap.close();
          } catch {}
          return;
        }

        // Close pending frame immediately (don't wait for async processing)
        const previousPending = pendingFrameRef.current;
        pendingFrameRef.current = bitmap;
        try {
          previousPending?.close();
        } catch {}

        // Process immediately if not already processing
        if (!isProcessingFrameRef.current) {
          isProcessingFrameRef.current = true;
          lastFrameTimeRef.current = now;
          
          // Single requestAnimationFrame - process immediately
          requestAnimationFrame(() => {
            const frameToProcess = pendingFrameRef.current;
            pendingFrameRef.current = null;
            isProcessingFrameRef.current = false;

            if (!frameToProcess || !canvasRef.current) {
              try {
                frameToProcess?.close();
              } catch {}
              return;
            }

            const canvas = canvasRef.current;
            let ctx = canvasContextRef.current;
            
            // Cache context - only create once
            if (!ctx) {
              const context = canvas.getContext("2d", {
                alpha: false,
                desynchronized: true,
                willReadFrequently: false,
                imageSmoothingEnabled: false, // Disable smoothing for performance
              });
              if (context) {
                ctx = context as CanvasRenderingContext2D;
                canvasContextRef.current = ctx;
              }
            }

            if (!ctx) {
              try {
                frameToProcess.close();
              } catch {}
              return;
            }

            // Only resize when size changes
            if (canvas.width !== frameToProcess.width || canvas.height !== frameToProcess.height) {
              canvas.width = frameToProcess.width;
              canvas.height = frameToProcess.height;
            }

            // Draw directly - no try/catch overhead in hot path
            ctx.drawImage(frameToProcess, 0, 0);
            try {
              frameToProcess.close();
            } catch {} // Close immediately after draw

            // Stream initialization - only check once, do it synchronously if possible
            // Only initialize stream if video element is available (not hidden during preview)
            if (!streamInitializedRef.current && videoRef.current) {
              const fps = isRecordingRef.current ? RECORDING_FPS : TARGET_FPS;
              streamRef.current = canvas.captureStream(fps);
              videoRef.current.srcObject = streamRef.current;
              videoRef.current.play().catch(() => {});
              streamInitializedRef.current = true;
            }
          });
        }
      });

      driverClientRef.current.startCameraFeed();

    } catch (e) {
      const errorMessage = e instanceof Error ? e.message : "Unknown error";
      setConnectionError(
        `Failed to connect: ${errorMessage}. Please ensure the driver application is running.`
      );
      setIsConnected(false);
      setIsConnecting(false);
    }
  };

  const handleStop = async () => {
    // Clear any pending recording timeout first
    if (recordingTimeoutRef.current) {
      clearTimeout(recordingTimeoutRef.current);
      recordingTimeoutRef.current = null;
    }

    if (driverClientRef.current) {
      if (isRecording) {
        // Stop recording and wait for it to complete
        try {
          await stopRecording();
        } catch (error) {
          console.error("Error stopping recording on cancel:", error);
          // Force stop even if there's an error
          setIsRecording(false);
          isRecordingRef.current = false;
        }
      }
      
      // Disconnect after stopping recording
      driverClientRef.current.stopCameraFeed();
      driverClientRef.current.disconnect();
    }
    
    // Clean up preview URL if exists
    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
      setPreviewUrl("");
    }
    
    // Reset state
    setRecordedBlob(null);
    setShowPreview(false);
    setUploadStatus("");
    
    setTestActive(false);
    navigate("/all-tests");
  };

  const handleAcceptRecording = async () => {
    if (recordedBlob) {
      // Batch state updates for better performance
      const newCount = recordedCount + 1;
      
      // Use functional updates to batch
      setAcceptedVideos((prev) => [...prev, recordedBlob]);
      setRecordedCount(newCount);
      setShowPreview(false);
      setUploadStatus(`View accepted! Total: ${newCount}/${MAX_VIEWS} views`);

      // Clean up preview URL and blob
      if (previewUrl) {
        URL.revokeObjectURL(previewUrl);
        setPreviewUrl("");
      }
      setRecordedBlob(null);

      // Reset stream initialization flag so stream can be re-created when "Record Another View" is clicked
      streamInitializedRef.current = false;

      // DON'T restore stream here - camera will be hidden
      // Canvas will continue receiving frames in background (for next recording)
      // Camera view will be shown when "Record Another View" is clicked

      // View-based logic:
      // - If max views reached, show final preview
      // - If Plain Sample: require at least 2 views before allowing finish
      // - If not Plain Sample: can finish at any view count (up to max)

      if (newCount >= MAX_VIEWS) {
        // Max views reached, show final preview
        setTimeout(() => {
          handleFinishRecording();
        }, 500);
      } else {
        // Show prompt to record another
        setShowRecordAnotherPrompt(true);
      }
    }
  };

  const handleRejectRecording = () => {
    setShowPreview(false);
    setRecordedBlob(null);
    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
      setPreviewUrl("");
    }
    setUploadStatus("");
  };

  const handleRecordAnother = async () => {
    setShowRecordAnotherPrompt(false);
    setUploadStatus("Starting camera...");

    // Clean up previous recording state
    setRecordedBlob(null);
    setPreviewUrl("");
    setShowPreview(false);

    // Ensure camera feed is running for the next recording
    if (driverClientRef.current && isConnected) {
      try {
        // Start camera feed if not already running
        await driverClientRef.current.startCameraFeed();
      } catch (error) {
        // Camera feed might already be running, that's okay
        console.log("Camera feed already running or error starting:", error);
      }
    }

    // Wait for React to re-mount and ensure at least one frame has been drawn
    await new Promise(resolve => setTimeout(resolve, 100));

    // Wait for video element to be fully mounted and ready
    // Use triple requestAnimationFrame to ensure React has finished rendering
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          if (canvasRef.current && videoRef.current) {
            const oldStream = streamRef.current;
            
            // If canvas has dimensions, create stream after small delay to avoid race conditions
            const canvas = canvasRef.current;
            if (canvas.width > 0 && canvas.height > 0) {
              // Small delay to let any pending frame draws complete (avoids canvas clearing race condition)
              setTimeout(() => {
                if (canvasRef.current && videoRef.current) {
                  // Always create fresh display stream to ensure continuity
                  const newDisplayStream = canvasRef.current.captureStream(TARGET_FPS);
                  videoRef.current.srcObject = newDisplayStream;
                  streamRef.current = newDisplayStream;
                  streamInitializedRef.current = true;
                  
                  // Clear upload status
                  setUploadStatus("");
                  
                  // Ensure video plays with retry mechanism
                  const tryPlay = () => {
                    if (videoRef.current && videoRef.current.srcObject === newDisplayStream) {
                      videoRef.current.play().catch((error) => {
                        // Only log if it's not an AbortError (expected when stream is switched)
                        if (error.name !== 'AbortError') {
                          // Retry after short delay
                          setTimeout(tryPlay, 100);
                        }
                      });
                    }
                  };
                  tryPlay();
                  
                  // Cleanup old stream
                  if (oldStream && oldStream !== newDisplayStream) {
                    oldStream.getTracks().forEach(track => {
                      if (track.readyState !== 'ended') track.stop();
                    });
                  }
                }
              }, 50); // Delay to let frame callback finish any pending draws
            } else {
              // Canvas not ready, retry after delay
              console.warn("Canvas not ready, retrying stream creation");
              setTimeout(() => {
                if (canvasRef.current && videoRef.current && canvasRef.current.width > 0) {
                  const newDisplayStream = canvasRef.current.captureStream(TARGET_FPS);
                  videoRef.current.srcObject = newDisplayStream;
                  streamRef.current = newDisplayStream;
                  streamInitializedRef.current = true;
                  setUploadStatus("");
                  videoRef.current.play().catch(() => {});
                }
              }, 200);
            }
          } else {
            // Elements not ready, clear status
            setUploadStatus("");
          }
        });
      });
    });
  };

  const handleFinishRecording = () => {
    setShowFinalPreview(true);
  };

  const handleSaveTest = async () => {
    try {
      setSaving(true);
      setSaveError("");
      setUploadStatus("Preparing to save test...");

      // Validate required fields
      if (!formData.scientist || !formData.testId) {
        throw new Error(
          "Missing required fields: Scientist name and Test ID are required"
        );
      }

      // Validate that we have at least one video
      if (acceptedVideos.length === 0) {
        throw new Error("At least one video recording is required to save the test");
      }

      // Validate and convert numeric fields
      const volume = formData.volume ? parseFloat(formData.volume) : undefined;
      const days = formData.days ? parseInt(formData.days, 10) : undefined;
      const dilution = formData.dilution ? parseFloat(formData.dilution) : undefined;

      if (formData.volume && (isNaN(volume!) || volume! <= 0)) {
        throw new Error("Volume must be a valid positive number");
      }
      if (formData.days && (isNaN(days!) || days! < 0)) {
        throw new Error("Days must be a valid non-negative integer");
      }
      if (formData.dilution && (isNaN(dilution!) || dilution! <= 0)) {
        throw new Error("Dilution must be a valid positive number");
      }

      // Store videos in IndexedDB and generate references
      setUploadStatus("Storing videos...");
      const videoReferences: string[] = [];
      const baseTimestamp = Date.now(); // Use single timestamp for all videos in this batch
      
      for (let i = 0; i < acceptedVideos.length; i++) {
        const blob = acceptedVideos[i];
        // Generate unique ID: testId_video_timestamp_index
        const videoId = `${formData.testId}_video_${baseTimestamp}_${i}`;
        const videoReference = `local://${videoId}`;
        
        console.log(`📹 Storing video ${i + 1}/${acceptedVideos.length}:`, {
          videoId: videoId,
          videoReference: videoReference,
          blobSize: blob.size,
          blobType: blob.type,
          videoIdFormat: videoId.includes('_video_') ? 'matches expected format' : 'unexpected format'
        });
        
        try {
          // Store video blob in IndexedDB
          await storeVideo(videoId, blob);
          
          // Create reference string (local:// prefix indicates IndexedDB storage)
          videoReferences.push(videoReference);
          
          console.log(`✅ Video ${i + 1} stored successfully:`, {
            videoId: videoId,
            reference: videoReference
          });
          
          // Update progress
          if (i < acceptedVideos.length - 1) {
            setUploadStatus(`Storing video ${i + 1} of ${acceptedVideos.length}...`);
          }
        } catch (error) {
          console.error(`❌ Error storing video ${i + 1}:`, error);
          throw new Error(`Failed to store video ${i + 1}: ${error instanceof Error ? error.message : 'Unknown error'}`);
        }
      }
      
      console.log("📹 All video references generated:", {
        count: videoReferences.length,
        references: videoReferences,
        allStartWithLocal: videoReferences.every(ref => ref.startsWith('local://'))
      });

      // Determine test type from selected options (default to Plain Sample when nothing is selected)
      const testType = selectedOptions.length > 0 
        ? selectedOptions.join(", ") 
        : "Plain Sample";

      // Prepare test data for API (using lightweight references instead of video data)
      const testDataToSave = {
        diagnosticianName: formData.scientist,
        testId: formData.testId,
        volume: volume,
        days: days,
        delution: dilution,
        dateOfTest: new Date().toLocaleDateString(),
        testType: testType,
        status: "Completed",
        videoUrl: videoReferences, // Contains references like "local://testId_video_timestamp_index"
        comments: comments.trim() || "", // Include comments
      };

      // Log summary of what was captured
      console.log("=== TEST CAPTURE SUMMARY ===");
      console.log("Form Data:", {
        scientist: formData.scientist,
        testId: formData.testId,
        volume: volume,
        days: days,
        dilution: dilution,
        testType: testType,
      });
      console.log(`Number of videos captured: ${acceptedVideos.length}`);
      console.log(`View count: ${recordedCount}`);
      console.log("📤 Video URL data being sent to API:", {
        videoUrl: testDataToSave.videoUrl,
        isArray: Array.isArray(testDataToSave.videoUrl),
        arrayLength: testDataToSave.videoUrl.length,
        allReferences: testDataToSave.videoUrl,
        allStartWithLocal: testDataToSave.videoUrl.every((ref: string) => ref.startsWith('local://'))
      });

      // Save to API
      setUploadStatus("Saving test to database...");
      const savedTest = await createTest(testDataToSave);

      console.log("Test saved successfully:", savedTest);
      setUploadStatus("Test saved successfully!");

      // Deactivate test mode before navigation
      setTestActive(false);

      // Navigate to all tests page after successful save
      setTimeout(() => {
        navigate("/all-tests");
      }, 1000);

    } catch (error) {
      console.error("Error saving test:", error);

      // Better error message handling
      let errorMessage = "Failed to save test. Please try again.";

      if (error instanceof Error) {
        errorMessage = error.message;
      } else if (typeof error === "string") {
        errorMessage = error;
      }

      setSaveError(errorMessage);
      setSaving(false);
      setUploadStatus("");
    }
  };

  const handleRejectTest = () => {
    // Go back to the form
    navigate("/new-test", { state: formData });
  };

  const stopRecording = async () => {
    if (!driverClientRef.current) return;

    // Clear timeout reference
    if (recordingTimeoutRef.current) {
      clearTimeout(recordingTimeoutRef.current);
      recordingTimeoutRef.current = null;
    }

    try {
      setUploadStatus("Stopping recording...");
      
      // Start video data request and stop recording in parallel
      const videoDataPromise = driverClientRef.current.waitForVideoDataAggressive(50000);
      
      // Start stopRecording but don't wait for it - video data can arrive via events
      // This allows us to proceed immediately when video_data event arrives (~2-3s)
      // Fire-and-forget: we don't need to wait for stopRecording response
      void driverClientRef.current.stopRecording(30000).catch((e) => {
        // More informative message - timeout is expected for slow processing
        if (e.message && e.message.includes("timeout")) {
          console.log("stop_recording taking longer than expected, continuing to wait for video data...");
        } else {
          console.warn("stop_recording error:", e);
        }
      });
      
      // Proceed immediately to video data retrieval
      // Video data often arrives via events faster than stopRecording response
      setUploadStatus("Processing video... Please wait.");
      
      // Try fast path (5s), fallback to full wait (50s)
      const videoData = await Promise.race([
        videoDataPromise,
        new Promise<ArrayBuffer>((_, reject) => 
          setTimeout(() => reject(new Error("Fast timeout")), 5000)
        )
      ]).catch(() => {
        setUploadStatus("Video processing taking longer... Please wait.");
        return videoDataPromise;
      });
      
      // Create preview
      const blob = new Blob([videoData], { type: "video/mp4" });
      setRecordedBlob(blob);
      setPreviewUrl(URL.createObjectURL(blob));
      
      // SEAMLESS STREAM SWITCHING: Create display stream BEFORE state updates
      // This ensures stream is ready before React re-renders
      if (canvasRef.current && videoRef.current) {
        const oldRecordingStream = streamRef.current;
        
        // Create new display stream first (maintains continuity)
        const newDisplayStream = canvasRef.current.captureStream(TARGET_FPS);
        
        // Switch video element to new stream immediately (before state updates)
        videoRef.current.srcObject = newDisplayStream;
        streamRef.current = newDisplayStream;
        streamInitializedRef.current = true;
        
        // Stop old recording stream tracks asynchronously (if different)
        if (oldRecordingStream && oldRecordingStream !== newDisplayStream) {
          requestAnimationFrame(() => {
            oldRecordingStream.getTracks().forEach(track => {
              if (track.readyState !== 'ended') {
                track.stop();
              }
            });
          });
        }
      }
      
      // Update state after stream is set (prevents play() interruption)
      setIsRecording(false);
      isRecordingRef.current = false;
      setUploadStatus("");
      setShowPreview(true);
      
      // Ensure video plays after React has finished rendering
      // Use requestAnimationFrame to ensure DOM is stable
      requestAnimationFrame(() => {
        if (videoRef.current && videoRef.current.srcObject === streamRef.current) {
          videoRef.current.play().catch((error) => {
            // Only log if it's not an AbortError (expected when element is removed/changed)
            if (error.name !== 'AbortError') {
              console.warn("Error playing video after stopping recording:", error);
            }
          });
        }
      });
    } catch (error) {
      console.error("Error stopping recording:", error);
      const errorMessage = error instanceof Error ? error.message : "Failed to stop recording";
      
      setUploadStatus(
        errorMessage.includes("timeout") || errorMessage.includes("Video data timeout")
          ? "Video processing timed out. The recording may be too large. Please try recording again."
          : `Failed to get video data: ${errorMessage}`
      );
      setIsRecording(false);
      isRecordingRef.current = false;
      
      // Restore higher FPS stream even on error - use seamless switching
      if (canvasRef.current && videoRef.current) {
        try {
          const oldStream = streamRef.current;
          
          // Create new display stream first
          const newDisplayStream = canvasRef.current.captureStream(TARGET_FPS);
          
          // Switch to new stream immediately
          videoRef.current.srcObject = newDisplayStream;
          streamRef.current = newDisplayStream;
          streamInitializedRef.current = true;
          
          // Stop old stream asynchronously
          if (oldStream && oldStream !== newDisplayStream) {
            requestAnimationFrame(() => {
              oldStream.getTracks().forEach(track => {
                if (track.readyState !== 'ended') {
                  track.stop();
                }
              });
            });
          }
          
          // Ensure video plays after DOM is stable
          requestAnimationFrame(() => {
            if (videoRef.current && videoRef.current.srcObject === streamRef.current) {
              videoRef.current.play().catch((error) => {
                // Only log if it's not an AbortError (expected when element is removed/changed)
                if (error.name !== 'AbortError') {
                  console.warn("Error playing video after recording error:", error);
                }
              });
            }
          });
        } catch (e) {
          console.warn("Error restoring stream after recording error:", e);
        }
      }
    }
  };

  const startRecording = async () => {
    if (!driverClientRef.current || !isConnected) {
      console.warn("Cannot start recording: driver not connected");
      setUploadStatus("Cannot record: camera not connected");
      return;
    }

    // Double-check that socket is actually connected
    if (!driverClientRef.current.isConnected()) {
      console.warn("Cannot start recording: socket not connected");
      setUploadStatus("Cannot record: camera connection lost");
      setIsConnected(false);
      return;
    }

    // Check if already recording - prevent multiple simultaneous recordings
    if (isRecording) {
      console.warn("Recording already in progress");
      setUploadStatus("A recording is already in progress");
      return;
    }

    // Check if max views reached
    if (recordedCount >= MAX_VIEWS) {
      setUploadStatus(`Maximum views (${MAX_VIEWS}) reached`);
      return;
    }

    // Ensure any previous recording cleanup is complete
    if (recordingTimeoutRef.current) {
      clearTimeout(recordingTimeoutRef.current);
      recordingTimeoutRef.current = null;
    }

    // Ensure canvas is ready before proceeding
    if (!canvasRef.current || !videoRef.current) {
      setUploadStatus("Camera not ready. Please wait...");
      return;
    }

    try {
      // Generate filename from form data - must end in .mkv
      const testId = formData.testId || 'test';
      const filename = `${testId}_${Date.now()}.mkv`;
      
      // Validate filename
      if (!filename || !filename.trim()) {
        setUploadStatus("Invalid filename: filename cannot be empty");
        return;
      }
      if (!filename.endsWith('.mkv')) {
        setUploadStatus("Invalid filename: filename must end with .mkv");
        return;
      }
      
      // Use "plain" for all sample types (backend only accepts "plain" for now)
      const sample = "plain";
      
      // Validate sample parameter
      if (sample !== "plain" && sample !== "sample") {
        setUploadStatus("Invalid sample type: must be 'plain' or 'sample'");
        return;
      }

      // SEAMLESS STREAM SWITCHING: Create new stream BEFORE stopping old one
      const oldStream = streamRef.current;
      let newStream: MediaStream | null = null;
      
      // Create new recording stream immediately (seamless switch)
      if (canvasRef.current) {
        newStream = canvasRef.current.captureStream(RECORDING_FPS);
      }

      // Start recording through driver - DO NOT set state until successful
      await driverClientRef.current.startRecording({ sample, filename });
      
      // Only set recording state after successful start
      setIsRecording(true);
      isRecordingRef.current = true;
      
      // Switch to new stream immediately (no delay)
      if (newStream && videoRef.current && canvasRef.current) {
        // Switch video element to new stream first (maintains continuity)
        videoRef.current.srcObject = newStream;
        streamRef.current = newStream;
        streamInitializedRef.current = true;
        
        // Wait for video element to process new stream before playing
        // This prevents AbortError from interrupting play() call
        requestAnimationFrame(() => {
          if (videoRef.current && videoRef.current.srcObject === newStream) {
            videoRef.current.play().catch((error) => {
              // Only log if it's not an AbortError (expected when stream is switched)
              if (error.name !== 'AbortError') {
                console.warn("Error playing video after stream switch:", error);
              }
            });
          }
        });
        
        // Now stop old stream tracks (if different from new stream)
        if (oldStream && oldStream !== newStream) {
          // Stop old stream tracks asynchronously to avoid blocking
          requestAnimationFrame(() => {
            oldStream.getTracks().forEach(track => {
              if (track.readyState !== 'ended') {
                track.stop();
              }
            });
          });
        }
      }
      
      // Clear any existing timeout
      if (recordingTimeoutRef.current) {
        clearTimeout(recordingTimeoutRef.current);
      }

      // Automatically stop recording after 3 seconds
      recordingTimeoutRef.current = setTimeout(async () => {
        if (driverClientRef.current) {
          try {
            await stopRecording();
          } catch (error) {
            console.error("Error in timeout stopRecording:", error);
            // Ensure state is reset even on error
            setIsRecording(false);
            isRecordingRef.current = false;
            setUploadStatus("Failed to stop recording. Please try again.");
          }
        }
        recordingTimeoutRef.current = null;
      }, 3000);
    } catch (error) {
      console.error("Error starting recording:", error);
      const errorMessage = error instanceof Error ? error.message : "Failed to start recording";
      
      // Reset recording state on error (should already be false, but ensure it)
      setIsRecording(false);
      isRecordingRef.current = false;
      
      // Handle specific error types with better messages
      if (errorMessage.includes("Socket is not connected") || errorMessage.includes("not connected")) {
        setUploadStatus("Connection lost. Please reconnect the camera and try again.");
        setIsConnected(false);
      } else if (errorMessage.includes("Socket is not initialized") || errorMessage.includes("not initialized")) {
        setUploadStatus("Camera connection error. Please reconnect and try again.");
        setIsConnected(false);
      } else if (errorMessage.includes("in use") || errorMessage.includes("resource")) {
        setUploadStatus("Camera is busy. Please wait a moment and try again.");
        // Wait a bit and suggest retry
        setTimeout(() => {
          setUploadStatus("");
        }, 3000);
      } else if (errorMessage.includes("timeout") || errorMessage.includes("Response timeout")) {
        setUploadStatus("Recording request timed out. The camera may be busy or disconnected. Please try again.");
        // Check connection status after timeout
        if (driverClientRef.current && !driverClientRef.current.isConnected()) {
          setIsConnected(false);
        }
      } else {
        setUploadStatus(`Failed to start recording: ${errorMessage}`);
      }
    }
  };

  return (
    <div className="flex flex-col items-center justify-center min-h-[60vh]">
      <h1 className="text-2xl font-bold mb-6 text-gray-900">
        {showFinalPreview
          ? "Test Summary - Review Before Saving"
          : showRecordAnotherPrompt
          ? `View Complete (${recordedCount}/${MAX_VIEWS})`
          : showPreview
          ? "Recording Preview"
          : "Camera Live View"}
      </h1>

      {/* Connection Error */}
      {connectionError && (
        <div className="flex justify-center mb-4 px-6 py-4 rounded-lg bg-red-50 border-2 border-red-200 max-w-2xl">
          <div className="flex items-start gap-3">
            <div className="text-red-600 text-2xl">⚠️</div>
            <div className="flex-1">
              <h3 className="text-red-800 font-semibold mb-2">Connection Error</h3>
              <p className="text-red-700 text-sm mb-3">{connectionError}</p>
              <div className="flex gap-2">
                <button
                  className="bg-red-600 hover:bg-red-700 text-white px-4 py-2 rounded-md font-semibold transition text-sm"
                  onClick={handleRetryConnection}
                  disabled={isConnecting}
                >
                  {isConnecting ? "Connecting..." : "Retry & Launch Driver"}
                </button>
                <button
                  className="bg-gray-600 hover:bg-gray-700 text-white px-4 py-2 rounded-md font-semibold transition text-sm"
                  onClick={() => navigate(-1)}
                >
                  Go Back
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Connecting Status */}
      {isConnecting && !connectionError && (
        <div className="flex justify-center mb-4 px-6 py-4 rounded-lg bg-blue-50 border-2 border-blue-200 max-w-2xl">
          <div className="flex items-center gap-3">
            <div className="animate-spin rounded-full h-5 w-5 border-b-2 border-blue-600"></div>
            <div>
              <p className="text-blue-800 font-semibold">
                Connecting to driver server...
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Upload Status */}
      {uploadStatus && (
        <div
          className={`mb-4 px-4 py-2 rounded-lg flex items-center gap-2 ${
            uploadStatus.includes("success")
              ? "bg-green-100 text-green-700"
              : uploadStatus.includes("failed")
              ? "bg-red-100 text-red-700"
              : uploadStatus.includes("Starting camera")
              ? "bg-blue-100 text-blue-700"
              : "bg-blue-100 text-blue-700"
          }`}
        >
          {uploadStatus.includes("Starting camera") && (
            <div className="animate-spin rounded-full h-4 w-4 border-2 border-blue-700 border-t-transparent"></div>
          )}
          {uploadStatus}
        </div>
      )}

      {/* Preview or Live View */}
      {showFinalPreview ? (
        <div className="w-full max-w-2xl">
          <div className="bg-blue-50 border-2 border-blue-300 rounded-xl p-8">
            <div className="text-6xl mb-6 text-center">📋</div>
            <h2 className="text-xl font-bold text-blue-900 mb-6 text-center">
              Review Your Test Information
            </h2>

            {/* Test Summary */}
            <div className="bg-white rounded-lg p-6 mb-6 shadow-sm">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-gray-800">
                <div className="border-b pb-3 md:border-b-0 md:pb-0">
                  <span className="font-semibold text-gray-600">
                    Laboratory Scientist:
                  </span>
                  <p className="text-lg mt-1">{formData.scientist || "N/A"}</p>
                </div>
                <div className="border-b pb-3 md:border-b-0 md:pb-0">
                  <span className="font-semibold text-gray-600">Test ID:</span>
                  <p className="text-lg mt-1">{formData.testId || "N/A"}</p>
                </div>
                <div className="border-b pb-3 md:border-b-0 md:pb-0">
                  <span className="font-semibold text-gray-600">Volume:</span>
                  <p className="text-lg mt-1">{formData.volume || "N/A"}</p>
                </div>
                <div className="border-b pb-3 md:border-b-0 md:pb-0">
                  <span className="font-semibold text-gray-600">
                    Days Since Previous Ejaculation:
                  </span>
                  <p className="text-lg mt-1">{formData.days || "N/A"}</p>
                </div>
                <div>
                  <span className="font-semibold text-gray-600">Dilution:</span>
                  <p className="text-lg mt-1">{formData.dilution || "N/A"}</p>
                </div>
                <div>
                  <span className="font-semibold text-gray-600">
                    Views Recorded:
                  </span>
                  <p className="text-lg mt-1">{recordedCount}</p>
                </div>
              </div>
            </div>

            {/* Recorded Videos Preview */}
            {acceptedVideos.length > 0 && (
              <div className="bg-white rounded-lg p-6 mb-6 shadow-sm">
                <h3 className="text-lg font-semibold text-gray-800 mb-4">
                  Recorded Videos ({acceptedVideos.length})
                </h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {acceptedVideos.map((videoBlob, index) => (
                    <div
                      key={index}
                      className="bg-gray-50 rounded-lg p-3 border border-gray-200"
                    >
                      <p className="text-sm font-medium text-gray-700 mb-2">
                        Recording {index + 1}
                      </p>
                      <video
                        src={URL.createObjectURL(videoBlob)}
                        controls
                        className="rounded-lg w-full aspect-video bg-black"
                      />
                      <p className="text-xs text-gray-500 mt-2">
                        Size: {(videoBlob.size / 1024 / 1024).toFixed(2)} MB
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Comment Section */}
            <div className="bg-white rounded-lg p-6 mb-6 shadow-sm border-2 border-blue-200">
              <div className="flex items-start gap-3 mb-3">
                <div className="text-2xl">💬</div>
                <div className="flex-1">
                  <h3 className="text-lg font-semibold text-gray-800 mb-1">
                    Add Comments
                  </h3>
                  <p className="text-sm text-gray-600 mb-3">
                    Please add any comments or notes about this test (recommended)
                  </p>
                </div>
              </div>
              <textarea
                value={comments}
                onChange={(e) => setComments(e.target.value)}
                placeholder="Enter your comments here... (e.g., observations, notes, or special conditions)"
                className="w-full px-4 py-3 border-2 border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none text-black bg-white resize-vertical min-h-[120px]"
                rows={5}
              />
              {comments.trim().length === 0 && (
                <div className="mt-2 flex items-center gap-2 text-amber-600 text-sm">
                  <span>⚠️</span>
                  <span>Comments are recommended to provide context for this test</span>
                </div>
              )}
            </div>

            <div className="bg-blue-100 border border-blue-200 rounded-lg p-4 text-center">
              <p className="text-blue-800 font-medium">
                Please review the information above carefully.
              </p>
              <p className="text-blue-700 text-sm mt-2">
                You have {recordedCount} view(s) ready. Click "Save Test" to
                save the test, or "Reject" to go back.
              </p>
            </div>

            {/* Save Error Message */}
            {saveError && (
              <div className="mt-4 bg-red-100 border border-red-300 rounded-lg p-4 text-center">
                <p className="text-red-800 font-semibold">{saveError}</p>
              </div>
            )}
          </div>
        </div>
      ) : showRecordAnotherPrompt ? (
        // Show only the prompt message, no camera view
        <div className="w-full max-w-lg">
          <div className="bg-green-50 border border-green-200 rounded-xl p-8 text-center">
            <div className="text-6xl mb-4">✓</div>
            <h2 className="text-2xl font-bold text-green-800 mb-4">
              View Accepted!
            </h2>
            <p className="text-green-700 mb-2">
              You have recorded {recordedCount} out of {MAX_VIEWS} views.
            </p>
            {isPlainSample && recordedCount < MIN_VIEWS_PLAIN_SAMPLE ? (
              <p className="text-orange-600 text-lg font-medium">
                Need {MIN_VIEWS_PLAIN_SAMPLE - recordedCount} more view(s) for Plain Sample (minimum {MIN_VIEWS_PLAIN_SAMPLE}).
              </p>
            ) : isPlainSample && recordedCount >= MIN_VIEWS_PLAIN_SAMPLE ? (
              <p className="text-green-600 text-lg font-medium">
                Minimum views reached for Plain Sample! Record more or finish the test.
              </p>
            ) : (
              <p className="text-green-600 text-lg font-medium">
                Record more views or finish the test.
              </p>
            )}
          </div>
        </div>
      ) : showPreview ? (
        <div className="w-full flex flex-col items-center">
          <div className="flex justify-center w-full">
            <video
              src={previewUrl}
              controls
              autoPlay
              loop
              className="rounded-2xl shadow-lg border border-slate-200 h-[75vh] bg-black max-w-full"
            />
          </div>
          <div className="mt-4 bg-blue-50 border border-blue-200 rounded-lg p-4">
            <p className="text-blue-800 font-medium mb-2">
              Review your recording
            </p>
            <p className="text-blue-600 text-sm">
              Please review the video above. Accept to upload or reject to
              record again.
            </p>
          </div>
        </div>
      ) : !isConnected || connectionError ? (
        <div className="w-full h-[75vh] bg-gray-100 rounded-2xl shadow-lg border border-slate-200 flex items-center justify-center">
          <div className="text-center text-gray-500">
            <div className="text-4xl mb-2">📷</div>
            <p className="font-medium">Camera feed unavailable</p>
            <p className="text-sm mt-1">Connect to driver to view camera</p>
          </div>
        </div>
      ) : (
        <>
          <canvas ref={canvasRef} style={{ display: 'none' }} />
          <div className="relative flex justify-center">
            <video
              ref={videoRef}
              autoPlay
              playsInline
              className="rounded-2xl shadow-lg border border-slate-200 h-[75vh]  bg-black"
            />
            {/* View Counter Overlay */}
            {!showPreview && (
              <div className="absolute top-4 left-4 bg-black/70 text-white px-4 py-2 rounded-lg text-sm font-medium">
                <div>
                  Views recorded: {recordedCount}/{MAX_VIEWS}
                </div>
                {isPlainSample && recordedCount > 0 && (
                  <div
                    className={`mt-1 ${
                      recordedCount >= MIN_VIEWS_PLAIN_SAMPLE
                        ? "text-green-400"
                        : "text-orange-400"
                    }`}
                  >
                    {recordedCount < MIN_VIEWS_PLAIN_SAMPLE
                      ? `Need ${MIN_VIEWS_PLAIN_SAMPLE - recordedCount} more view(s) for Plain Sample`
                      : "Minimum views met for Plain Sample"}
                  </div>
                )}
              </div>
            )}
          </div>
        </>
      )}

      <div className="mt-8 flex gap-4">
        {showFinalPreview ? (
          // Final preview buttons - Save or Reject
          <>
            <button
              className="bg-green-check hover:bg-green-700 text-white px-8 py-3 rounded-lg font-semibold shadow transition text-lg flex items-center gap-2 disabled:bg-gray-400 disabled:cursor-not-allowed"
              onClick={handleSaveTest}
              disabled={saving}
            >
              {saving ? "Saving..." : "✓ Save Test"}
            </button>
            <button
              className="bg-red-600 hover:bg-red-700 text-white px-8 py-3 rounded-lg font-semibold shadow transition text-lg flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
              onClick={handleRejectTest}
              disabled={saving}
            >
              ✗ Reject & Go Back
            </button>
          </>
        ) : showRecordAnotherPrompt ? (
          // Record another prompt buttons
          <>
            <button
              className="bg-green-check hover:bg-green-700 text-white px-6 py-2 rounded-lg font-semibold shadow transition text-lg"
              onClick={handleRecordAnother}
              disabled={recordedCount >= MAX_VIEWS}
            >
              {recordedCount >= MAX_VIEWS
                ? "Maximum Views Reached"
                : "Record Another View"}
            </button>
            {/* Show "No, Finish" button if minimum views met (for Plain Sample) or any views (for non-Plain Sample) */}
            {recordedCount >= minViews && (
              <button
                className="bg-gray-600 hover:bg-gray-700 text-white px-6 py-2 rounded-lg font-semibold shadow transition text-lg"
                onClick={handleFinishRecording}
              >
                No, Finish
              </button>
            )}
          </>
        ) : showPreview ? (
          // Preview mode buttons
          <>
            <button
              className="bg-green-check hover:bg-green-700 text-white px-6 py-2 rounded-lg font-semibold shadow transition flex items-center gap-2"
              onClick={handleAcceptRecording}
            >
              ✓ Accept Recording
            </button>
            <button
              className="bg-red-600 hover:bg-red-700 text-white px-6 py-2 rounded-lg font-semibold shadow transition flex items-center gap-2"
              onClick={handleRejectRecording}
            >
              ✗ Reject & Record Again
            </button>
          </>
        ) : isRecording ? (
          // Recording in progress - no buttons, recording will stop automatically
          null
        ) : (
          // Ready to record buttons
          <>
            <button
              className="bg-green-check hover:bg-green-700 text-white px-6 py-2 rounded-lg font-semibold shadow transition disabled:bg-gray-400 disabled:cursor-not-allowed"
              onClick={startRecording}
              disabled={recordedCount >= MAX_VIEWS || !isConnected || isConnecting}
            >
              {recordedCount >= MAX_VIEWS
                ? "Maximum Views Reached"
                : !isConnected
                ? "Waiting for Connection..."
                : "🔴 Start Recording"}
            </button>
            <button
              className="bg-red-600 hover:bg-red-700 text-white px-6 py-2 rounded-lg font-semibold shadow transition"
              onClick={handleStop}
            >
              Cancel
            </button>
          </>
        )}
      </div>
    </div>
  );
};

export default CameraView;
