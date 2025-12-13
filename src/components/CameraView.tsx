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

        // Set up frame callback to draw frames to canvas
        driverClientRef.current.onFrame((bitmap) => {
          if (!bitmap || !canvasRef.current || !videoRef.current || !driverClientRef.current) {
            // Close bitmap if we can't use it
            if (bitmap) {
              try {
                bitmap.close();
              } catch (e) {
                // Ignore if already closed
              }
            }
            return;
          }

          const canvas = canvasRef.current;
          const ctx = canvas.getContext("2d", {
            alpha: false,
            desynchronized: true,
          });

          if (!ctx) {
            // Close bitmap if we can't draw
            try {
              bitmap.close();
            } catch (e) {
              // Ignore if already closed
            }
            return;
          }

          // Set canvas size to match bitmap (only when size changes)
          if (canvas.width !== bitmap.width || canvas.height !== bitmap.height) {
            canvas.width = bitmap.width;
            canvas.height = bitmap.height;
          }

          // Draw bitmap to canvas immediately (synchronously) before bitmap is closed
          try {
            ctx.drawImage(bitmap, 0, 0);
          } catch (error) {
            console.error("Error drawing bitmap:", error);
          } finally {
            // Close bitmap after drawing
            try {
              bitmap.close();
            } catch (e) {
              // Ignore if already closed
            }
          }

          // Initialize stream only once on first frame (can be async)
          if (!streamInitializedRef.current && videoRef.current && canvas) {
            // Cancel any pending stream initialization
            if (animationFrameIdRef.current !== null) {
              cancelAnimationFrame(animationFrameIdRef.current);
            }

            // Use requestAnimationFrame just for stream setup to avoid blocking
            animationFrameIdRef.current = requestAnimationFrame(() => {
              if (!streamInitializedRef.current && canvasRef.current && videoRef.current) {
                streamRef.current = canvasRef.current.captureStream(30); // 30 fps
                if (videoRef.current) {
                  videoRef.current.srcObject = streamRef.current;
                }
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

      // Set up frame callback
      driverClientRef.current.onFrame((bitmap) => {
        if (!bitmap || !canvasRef.current || !videoRef.current) {
          // Close bitmap if we can't use it
          if (bitmap) {
            try {
              bitmap.close();
            } catch (e) {
              // Ignore if already closed
            }
          }
          return;
        }

        const canvas = canvasRef.current;
        const ctx = canvas.getContext("2d", {
          alpha: false,
          desynchronized: true,
        });

        if (!ctx) {
          // Close bitmap if we can't draw
          try {
            bitmap.close();
          } catch (e) {
            // Ignore if already closed
          }
          return;
        }

        // Set canvas size to match bitmap (only when size changes)
        if (canvas.width !== bitmap.width || canvas.height !== bitmap.height) {
          canvas.width = bitmap.width;
          canvas.height = bitmap.height;
        }

        // Draw bitmap to canvas immediately (synchronously) before bitmap is closed
        try {
          ctx.drawImage(bitmap, 0, 0);
        } catch (error) {
          console.error("Error drawing bitmap:", error);
        } finally {
          // Close bitmap after drawing
          try {
            bitmap.close();
          } catch (e) {
            // Ignore if already closed
          }
        }

        // Initialize stream only once on first frame (can be async)
        if (!streamInitializedRef.current && videoRef.current && canvas) {
          // Cancel any pending stream initialization
          if (animationFrameIdRef.current !== null) {
            cancelAnimationFrame(animationFrameIdRef.current);
          }

          // Use requestAnimationFrame just for stream setup to avoid blocking
          animationFrameIdRef.current = requestAnimationFrame(() => {
            if (!streamInitializedRef.current && canvasRef.current && videoRef.current) {
              streamRef.current = canvasRef.current.captureStream(30); // 30 fps
              if (videoRef.current) {
                videoRef.current.srcObject = streamRef.current;
              }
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
      // Store the video locally, don't upload to API yet
      setAcceptedVideos((prev) => [...prev, recordedBlob]);
      setUploadStatus(`View accepted! Total: ${recordedCount + 1}/${MAX_VIEWS} views`);

      setShowPreview(false);
      const newCount = recordedCount + 1;
      setRecordedCount(newCount);

      // Clean up preview URL and blob
      if (previewUrl) {
        URL.revokeObjectURL(previewUrl);
        setPreviewUrl("");
      }
      setRecordedBlob(null);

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

  const handleRecordAnother = () => {
    setShowRecordAnotherPrompt(false);
    setUploadStatus("");

    // Clean up previous recording state
    setRecordedBlob(null);
    setPreviewUrl("");
    setShowPreview(false);

    // Restart the video element to ensure it displays the camera feed
    // Use a small delay to ensure state updates are complete
    setTimeout(() => {
      if (videoRef.current) {
        // If we have a stream, ensure it's assigned and playing
        if (streamRef.current) {
          if (videoRef.current.srcObject !== streamRef.current) {
            videoRef.current.srcObject = streamRef.current;
          }
          // Reload and play the video
          videoRef.current.load();
          videoRef.current.play().catch((error) => {
            console.warn("Error playing video after record another:", error);
          });
        } else if (isConnected && driverClientRef.current) {
          // Stream might have been lost, but connection is still active
          // The onFrame callback should reinitialize it, but force a reload
          videoRef.current.load();
          videoRef.current.play().catch((error) => {
            console.warn("Error playing video after record another:", error);
          });
        }
      }
    }, 100);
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
      
      console.log("📹 Storing videos to IndexedDB:", {
        testId: formData.testId,
        videoCount: acceptedVideos.length,
        timestamp: baseTimestamp,
        testIdFormat: typeof formData.testId
      });
      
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
      const stopPromise = driverClientRef.current.stopRecording(15000).catch((e) => {
        console.warn("stop_recording response timeout (non-blocking):", e);
      });
      
      await stopPromise;
      setUploadStatus("Processing video... Please wait.");
      
      // Try fast path (10s), fallback to full wait (50s)
      const videoData = await Promise.race([
        videoDataPromise,
        new Promise<ArrayBuffer>((_, reject) => 
          setTimeout(() => reject(new Error("Fast timeout")), 10000)
        )
      ]).catch(() => {
        setUploadStatus("Video processing taking longer... Please wait.");
        return videoDataPromise;
      });
      
      // Create preview
      const blob = new Blob([videoData], { type: "video/mp4" });
      setRecordedBlob(blob);
      setPreviewUrl(URL.createObjectURL(blob));
      setShowPreview(true);
      setIsRecording(false);
      setUploadStatus("");
    } catch (error) {
      console.error("Error stopping recording:", error);
      const errorMessage = error instanceof Error ? error.message : "Failed to stop recording";
      
      setUploadStatus(
        errorMessage.includes("timeout") || errorMessage.includes("Video data timeout")
          ? "Video processing timed out. The recording may be too large. Please try recording again."
          : `Failed to get video data: ${errorMessage}`
      );
      setIsRecording(false);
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
    // Wait a bit if we just stopped a recording
    if (recordingTimeoutRef.current) {
      clearTimeout(recordingTimeoutRef.current);
      recordingTimeoutRef.current = null;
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
      
      // Use "plain" if Plain Sample is selected, otherwise "sample"
      // Driver expects: sample (sampleType) and filename (full_filename)
      const sample = isPlainSample ? "plain" : "sample";
      
      // Validate sample parameter
      if (sample !== "plain" && sample !== "sample") {
        setUploadStatus("Invalid sample type: must be 'plain' or 'sample'");
        return;
      }

      // Start recording through driver - DO NOT set state until successful
      await driverClientRef.current.startRecording({ sample, filename });
      
      // Only set recording state after successful start
      setIsRecording(true);
      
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

      {/* View Counter */}
      {!showRecordAnotherPrompt && !showPreview && (
        <div className="mb-2 text-gray-600 text-sm font-medium">
          <div>
            Views recorded: {recordedCount}/{MAX_VIEWS}
          </div>
          {isPlainSample && recordedCount > 0 && (
            <div
              className={`mt-1 ${
                recordedCount >= MIN_VIEWS_PLAIN_SAMPLE
                  ? "text-green-600"
                  : "text-orange-600"
              }`}
            >
              {recordedCount < MIN_VIEWS_PLAIN_SAMPLE
                ? `Need ${MIN_VIEWS_PLAIN_SAMPLE - recordedCount} more view(s) for Plain Sample`
                : "Minimum views met for Plain Sample"}
            </div>
          )}
        </div>
      )}

      {/* Recording Indicator */}
      {isRecording && (
        <div className="mb-4 bg-red-600 text-white px-4 py-2 rounded-lg flex items-center gap-3">
          <div className="w-3 h-3 bg-white rounded-full animate-pulse"></div>
          <span className="font-semibold">Recording...</span>
        </div>
      )}

      {/* Connection Error */}
      {connectionError && (
        <div className="mb-4 px-6 py-4 rounded-lg bg-red-50 border-2 border-red-200 max-w-2xl">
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
        <div className="mb-4 px-6 py-4 rounded-lg bg-blue-50 border-2 border-blue-200 max-w-2xl">
          <div className="flex items-center gap-3">
            <div className="animate-spin rounded-full h-5 w-5 border-b-2 border-blue-600"></div>
            <div>
              <p className="text-blue-800 font-semibold">Connecting to driver server...</p>
              <p className="text-blue-600 text-sm mt-1">
                Please ensure the driver application is running on http://localhost:8000
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Upload Status */}
      {uploadStatus && (
        <div
          className={`mb-4 px-4 py-2 rounded-lg ${
            uploadStatus.includes("success")
              ? "bg-green-100 text-green-700"
              : uploadStatus.includes("failed")
              ? "bg-red-100 text-red-700"
              : "bg-blue-100 text-blue-700"
          }`}
        >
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
        <div className="w-full max-w-lg">
          <video
            src={previewUrl}
            controls
            autoPlay
            loop
            className="rounded-2xl shadow-lg border border-slate-200 w-full aspect-video bg-black"
          />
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
        <div className="w-full max-w-lg aspect-video bg-gray-100 rounded-2xl shadow-lg border border-slate-200 flex items-center justify-center">
          <div className="text-center text-gray-500">
            <div className="text-4xl mb-2">📷</div>
            <p className="font-medium">Camera feed unavailable</p>
            <p className="text-sm mt-1">Connect to driver to view camera</p>
          </div>
        </div>
      ) : (
        <>
          <canvas ref={canvasRef} style={{ display: 'none' }} />
          <video
            ref={videoRef}
            autoPlay
            playsInline
            className="rounded-2xl shadow-lg border border-slate-200 w-full max-w-lg aspect-video bg-black"
          />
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
