import { useEffect, useRef, useState } from "react";
import DriverClient from "../services/driverClient";

const TestCamera = () => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const driverClientRef = useRef<DriverClient | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const streamInitializedRef = useRef<boolean>(false);
  const animationFrameIdRef = useRef<number | null>(null);

  // Performance optimization refs
  const canvasContextRef = useRef<CanvasRenderingContext2D | null>(null);
  const isProcessingFrameRef = useRef(false);
  const lastFrameTimeRef = useRef(0);
  const pendingFrameRef = useRef<ImageBitmap | null>(null);
  
  // FPS constants
  const TARGET_FPS = 30;
  const FRAME_INTERVAL = 1000 / TARGET_FPS;

  const [connectionError, setConnectionError] = useState<string>("");
  const [isConnecting, setIsConnecting] = useState(true);
  const [isConnected, setIsConnected] = useState(false);

  const connectToDriver = async () => {
    if (!driverClientRef.current) {
      const driverClient = new DriverClient();
      driverClientRef.current = driverClient;
    }

    setIsConnecting(true);
    setConnectionError("");

    try {
      // Automatically launch driver app first (direct launch)
      driverClientRef.current.launchDriverApp();

      // Wait 4 seconds for the app to launch and start the server
      await new Promise((resolve) => setTimeout(resolve, 4000));

      // Connect to driver server
      await driverClientRef.current.connect(5000, true);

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
        driverClientRef.current.onFrame((bitmap) => {
          if (
            !bitmap ||
            !canvasRef.current ||
            !videoRef.current ||
            !driverClientRef.current
          ) {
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

          const now = Date.now();
          
          // Throttle frames - only process if enough time has passed
          if (now - lastFrameTimeRef.current < FRAME_INTERVAL) {
            // Drop this frame to prevent queue buildup
            try {
              bitmap.close();
            } catch (e) {
              // Ignore if already closed
            }
            return;
          }

          // If there's a pending frame, close it (drop old frames)
          if (pendingFrameRef.current) {
            try {
              pendingFrameRef.current.close();
            } catch (e) {
              // Ignore if already closed
            }
          }

          // Store this frame as pending
          pendingFrameRef.current = bitmap;

          // Process frame asynchronously to avoid blocking
          if (!isProcessingFrameRef.current) {
            isProcessingFrameRef.current = true;
            lastFrameTimeRef.current = now;
            
            // Use requestAnimationFrame to defer drawing
            requestAnimationFrame(() => {
              const frameToProcess = pendingFrameRef.current;
              pendingFrameRef.current = null;

              if (!frameToProcess || !canvasRef.current) {
                isProcessingFrameRef.current = false;
                return;
              }

              const canvas = canvasRef.current;
              
              // Get or cache canvas context
              let ctx = canvasContextRef.current;
              if (!ctx) {
                ctx = canvas.getContext("2d", {
                  alpha: false,
                  desynchronized: true,
                  willReadFrequently: false, // Optimize for write-only operations
                });
                if (ctx) {
                  canvasContextRef.current = ctx;
                }
              }

              if (!ctx) {
                try {
                  frameToProcess.close();
                } catch (e) {
                  // Ignore if already closed
                }
                isProcessingFrameRef.current = false;
                return;
              }

              // Only resize when size changes
              if (canvas.width !== frameToProcess.width || canvas.height !== frameToProcess.height) {
                canvas.width = frameToProcess.width;
                canvas.height = frameToProcess.height;
              }

              // Draw bitmap
              try {
                ctx.drawImage(frameToProcess, 0, 0);
              } catch (error) {
                console.error("Error drawing bitmap:", error);
              } finally {
                try {
                  frameToProcess.close();
                } catch (e) {
                  // Ignore if already closed
                }
                isProcessingFrameRef.current = false;
              }

              // Initialize stream only once on first frame
              if (!streamInitializedRef.current && videoRef.current && canvas) {
                // Cancel any pending stream initialization
                if (animationFrameIdRef.current !== null) {
                  cancelAnimationFrame(animationFrameIdRef.current);
                }

                // Use requestAnimationFrame just for stream setup to avoid blocking
                animationFrameIdRef.current = requestAnimationFrame(() => {
                  if (!streamInitializedRef.current && canvasRef.current && videoRef.current) {
                    streamRef.current = canvasRef.current.captureStream(TARGET_FPS);
                    if (videoRef.current) {
                      videoRef.current.srcObject = streamRef.current;
                    }
                    streamInitializedRef.current = true;
                  }
                });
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
      await new Promise((resolve) => setTimeout(resolve, 4000));

      // Try to connect
      await driverClientRef.current.connect(5000, true);

      // Start camera feed
      await driverClientRef.current.startCamera();

      setIsConnected(true);
      setIsConnecting(false);

      // Reset stream initialization flag
      streamInitializedRef.current = false;

      // Set up frame callback with performance optimizations
      driverClientRef.current.onFrame((bitmap) => {
        if (
          !bitmap ||
          !canvasRef.current ||
          !videoRef.current ||
          !driverClientRef.current
        ) {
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

        const now = Date.now();
        
        // Throttle frames - only process if enough time has passed
        if (now - lastFrameTimeRef.current < FRAME_INTERVAL) {
          // Drop this frame to prevent queue buildup
          try {
            bitmap.close();
          } catch (e) {
            // Ignore if already closed
          }
          return;
        }

        // If there's a pending frame, close it (drop old frames)
        if (pendingFrameRef.current) {
          try {
            pendingFrameRef.current.close();
          } catch (e) {
            // Ignore if already closed
          }
        }

        // Store this frame as pending
        pendingFrameRef.current = bitmap;

        // Process frame asynchronously to avoid blocking
        if (!isProcessingFrameRef.current) {
          isProcessingFrameRef.current = true;
          lastFrameTimeRef.current = now;
          
          // Use requestAnimationFrame to defer drawing
          requestAnimationFrame(() => {
            const frameToProcess = pendingFrameRef.current;
            pendingFrameRef.current = null;

            if (!frameToProcess || !canvasRef.current) {
              isProcessingFrameRef.current = false;
              return;
            }

            const canvas = canvasRef.current;
            
            // Get or cache canvas context
            let ctx = canvasContextRef.current;
            if (!ctx) {
              ctx = canvas.getContext("2d", {
                alpha: false,
                desynchronized: true,
                willReadFrequently: false, // Optimize for write-only operations
              });
              if (ctx) {
                canvasContextRef.current = ctx;
              }
            }

            if (!ctx) {
              try {
                frameToProcess.close();
              } catch (e) {
                // Ignore if already closed
              }
              isProcessingFrameRef.current = false;
              return;
            }

            // Only resize when size changes
            if (canvas.width !== frameToProcess.width || canvas.height !== frameToProcess.height) {
              canvas.width = frameToProcess.width;
              canvas.height = frameToProcess.height;
            }

            // Draw bitmap
            try {
              ctx.drawImage(frameToProcess, 0, 0);
            } catch (error) {
              console.error("Error drawing bitmap:", error);
            } finally {
              try {
                frameToProcess.close();
              } catch (e) {
                // Ignore if already closed
              }
              isProcessingFrameRef.current = false;
            }

            // Initialize stream only once on first frame
            if (!streamInitializedRef.current && videoRef.current && canvas) {
              // Cancel any pending stream initialization
              if (animationFrameIdRef.current !== null) {
                cancelAnimationFrame(animationFrameIdRef.current);
              }

              // Use requestAnimationFrame just for stream setup to avoid blocking
              animationFrameIdRef.current = requestAnimationFrame(() => {
                if (!streamInitializedRef.current && canvasRef.current && videoRef.current) {
                  streamRef.current = canvasRef.current.captureStream(TARGET_FPS);
                  if (videoRef.current) {
                    videoRef.current.srcObject = streamRef.current;
                  }
                  streamInitializedRef.current = true;
                }
              });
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

  useEffect(() => {
    const driverClient = new DriverClient();
    const currentClient = driverClient;
    driverClientRef.current = driverClient;

    connectToDriver();

    return () => {
      // Cancel any pending animation frames
      if (animationFrameIdRef.current !== null) {
        cancelAnimationFrame(animationFrameIdRef.current);
        animationFrameIdRef.current = null;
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
  }, []);

  return (
    <div className="m-10 flex flex-col items-center justify-center min-h-[70vh]">
      

      {/* Connection Error */}
      {connectionError && (
        <div className="mb-4 px-6 py-4 rounded-lg bg-red-50 border-2 border-red-200 max-w-2xl w-full">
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
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Connecting Status */}
      {isConnecting && !connectionError && (
        <div className=" mt-4 mb-4 px-6 py-4 rounded-lg bg-blue-50 border-2 border-blue-200 max-w-2xl w-full">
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

      {/* Camera Preview */}
      {!isConnected || connectionError ? (
        <div className="w-full max-w-lg h-[60vh] aspect-square bg-gray-100 rounded-2xl shadow-lg border border-slate-200 flex items-center justify-center">
          <div className="text-center text-gray-500">
            <div className="text-4xl mb-2">📷</div>
            <p className="font-medium">Camera feed unavailable</p>
            <p className="text-sm mt-1">Connect to driver to view camera</p>
          </div>
        </div>
      ) : (
        <>
          <canvas ref={canvasRef} style={{ display: "none" }} />
          <video
            ref={videoRef}
            autoPlay
            playsInline
            className="rounded-2xl shadow-lg border border-slate-200 w-full max-w-lg h-[60vh] aspect-square bg-black object-cover"
          />
        </>
      )}

      {isConnected && (
        <div className="mt-4 text-center text-green-600 font-medium">
          Camera connected and streaming
        </div>
      )}
    </div>
  );
};

export default TestCamera;

