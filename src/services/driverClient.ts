import { io, Socket } from 'socket.io-client';

const DRIVER_URL = "http://localhost:8000";
const DRIVER_VERSIONS = [
    "v0.0.9",
    "v0.0.10",
    "v0.0.11"
];

interface PendingRequest {
    resolve: (value: any) => void;
    reject: (error: Error) => void;
    timer: ReturnType<typeof setTimeout>;
    listener: (resp: any) => void;
}

class DriverClient {
    private socket: Socket | null = null;
    private frameCallback: ((bitmap: ImageBitmap | null) => void) | null = null;
    private onDisconnectCallback: ((reason: string) => void) | null = null;
    private _recordingTimer: ReturnType<typeof setInterval> | null = null;
    private _pendingRequests: Map<string, PendingRequest> = new Map();

    private _initializeSocket() {
        if (this.socket) {
            this.socket.off("disconnect");
            this.socket.off("connect");
            this.socket.off("connect_error");
            this.socket.close();
            this.socket = null;
        }

        try {
            this.socket = io(DRIVER_URL, {
                reconnectionDelay: 500,
                reconnectionAttempts: 5,
                transports: ["websocket"],
                timeout: 20000,
            });

            this.socket.on("disconnect", (reason: string) => {
                console.warn(`DriverClient: socket disconnected (${reason})`);
                if (this.onDisconnectCallback) {
                    this.onDisconnectCallback(reason);
                }
                this.stopCameraFeed();
            });

            // Handle connection errors
            this.socket.on("connect_error", (error: Error) => {
                console.error("Socket connection error:", error);
            });
        } catch (error) {
            console.error("Socket initialization error:", error);
            this.socket = null;
        }
    }

    async connect(connectTimeoutMs: number = 3000, launchAppIfNeeded: boolean = false): Promise<void> {
        try {
            this._initializeSocket();
            let isConnected = await this._waitForConnection(connectTimeoutMs);
            if (!isConnected) {
                if (launchAppIfNeeded) {
                    // Note: This will only work if called from a user gesture
                    // For automatic launches, the caller should use launchDriverApp() from a click handler
                    this._launchDriverApp();
                    // Wait a bit for the app to launch and start the server
                    await new Promise(resolve => setTimeout(resolve, 2000));
                }
                const secondTry = await this._waitForConnection(10000);
                if (!secondTry) {
                    throw new Error("Unable to connect to driver. Please ensure the driver application is running.");
                }
            }

            if (!this.socket || !this.socket.connected) {
                throw new Error("Socket connection failed");
            }

            const driverVersion = (
                await this.emitWithResponse("status", null, 2000)
            ).message as string;
            console.log(`DriverClient: driver version = ${driverVersion}`);
            if (!DRIVER_VERSIONS.includes(driverVersion)) {
                throw new Error(
                    `Driver outdated (${driverVersion}), required one of: ${DRIVER_VERSIONS.join(", ")}\n` +
                    `Download the latest version from https://drive.google.com/drive/folders/1QkZuwXpiiEn8NIBsdDrCS_VIKQxwJsPp?usp=sharing`,
                );
            }
        } catch (error) {
            console.error("Driver connection error:", error);
            throw error;
        }
    }

    private _waitForConnection(timeoutMs: number): Promise<boolean> {
        return new Promise((resolve) => {
            if (!this.socket) {
                return resolve(false);
            }

            // If already connected, resolve immediately
            if (this.socket.connected) {
                return resolve(true);
            }

            const start = Date.now();
            let resolved = false;

            // Listen for connect event
            const onConnect = () => {
                if (!resolved) {
                    resolved = true;
                    this.socket?.off("connect", onConnect);
                    this.socket?.off("connect_error", onError);
                    clearTimeout(timeout);
                    resolve(true);
                }
            };

            // Listen for connection errors
            const onError = (error: Error) => {
                console.warn("Connection attempt failed:", error);
                // Don't resolve on error, let timeout handle it
            };

            // Timeout handler
            const timeout = setTimeout(() => {
                if (!resolved) {
                    resolved = true;
                    this.socket?.off("connect", onConnect);
                    this.socket?.off("connect_error", onError);
                    resolve(false);
                }
            }, timeoutMs);

            // Attach event listeners
            this.socket.on("connect", onConnect);
            this.socket.on("connect_error", onError);

            // Check periodically in case connection happens between checks
            const check = () => {
                if (resolved) return;
                const socket = this.socket;
                if (!socket) {
                    clearTimeout(timeout);
                    resolve(false);
                    return;
                }
                if (socket.connected) {
                    clearTimeout(timeout);
                    socket.off("connect", onConnect);
                    socket.off("connect_error", onError);
                    resolved = true;
                    resolve(true);
                    return;
                }
                if (Date.now() - start >= timeoutMs) {
                    return; // Let timeout handle it
                }
                setTimeout(check, 100);
            };
            check();
        });
    }

    private _launchDriverApp() {
        window.location.href = "checkcells-driver://open";
    }

    /**
     * Launch the native driver application via a custom URI.
     * This must be called from a user gesture (click event).
     */
    launchDriverApp() {
        this._launchDriverApp();
    }

    disconnect() {
        // Clean up all pending requests
        for (const request of this._pendingRequests.values()) {
            clearTimeout(request.timer);
            this.socket?.off("response", request.listener);
            request.reject(new Error("Socket disconnected"));
        }
        this._pendingRequests.clear();

        if (this.socket) {
            this.socket.off("disconnect");
            this.socket.close();
            this.socket = null;
        }
        this.stopCameraFeed();
    }

    emitWithResponse(eventName: string, data: any = null, timeoutMs: number = 5000): Promise<any> {
        return new Promise((resolve, reject) => {
            if (!this.socket) {
                return reject(new Error("Socket is not initialized"));
            }

            // Check if socket is actually connected
            if (!this.socket.connected) {
                return reject(new Error("Socket is not connected"));
            }

            // Generate unique request ID for tracking this specific request
            // Used as Map key to track and clean up this request's resources
            const requestId = `${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;

            // Create response handler scoped to this request
            // Note: Backend doesn't send request IDs, so we rely on socket.io's 'once' 
            // to ensure each listener only fires once. Each request gets its own listener.
            const responseListener = (resp: any) => {
                // Retrieve this specific request using requestId as Map key
                const request = this._pendingRequests.get(requestId);
                if (!request) {
                    // Request was already cleaned up (timeout or disconnect), ignore this response
                    return;
                }

                // Remove from pending requests using requestId
                this._pendingRequests.delete(requestId);
                clearTimeout(request.timer);
                this.socket?.off("response", responseListener);

                if (resp.response === true) {
                    request.resolve(resp);
                } else {
                    request.reject(new Error(resp.message || "Driver returned failure"));
                }
            };

            // Create timeout handler
            const timer = setTimeout(() => {
                const request = this._pendingRequests.get(requestId);
                if (request) {
                    this._pendingRequests.delete(requestId);
                    this.socket?.off("response", responseListener);
                    request.reject(new Error("Response timeout"));
                }
            }, timeoutMs);

            // Store request with its handler
            const pendingRequest: PendingRequest = {
                resolve,
                reject,
                timer,
                listener: responseListener
            };
            this._pendingRequests.set(requestId, pendingRequest);

            try {
                // Attach listener BEFORE emitting to avoid race condition
                this.socket.once("response", responseListener);

                // Emit the request
                if (data == null) {
                    this.socket.emit(eventName);
                } else {
                    this.socket.emit(eventName, data);
                }
            } catch (error: any) {
                // Clean up on error
                this._pendingRequests.delete(requestId);
                clearTimeout(timer);
                this.socket?.off("response", responseListener);
                reject(new Error(`Socket emit error: ${error.message}`));
            }
        });
    }

    onFrame(callback: (bitmap: ImageBitmap | null) => void) {
        this.frameCallback = callback;
    }

    startCameraFeed() {
        if (!this.socket) {
            console.error("DriverClient: startCameraFeed() called before socket init");
            return;
        }

        // Frame throttling at socket level to prevent queue buildup
        let lastFrameTime = 0;
        const MIN_FRAME_INTERVAL = 33; // ~30 FPS max (1000ms / 30fps = 33ms)

        try {
            this.socket.on("frame", async (arrayBuffer: ArrayBuffer) => {
                if (!this.frameCallback || !this.socket) return;

                if (!arrayBuffer) {
                    this.frameCallback(null);
                    return;
                }

                // Throttle at socket level - drop frames arriving too fast
                const now = Date.now();
                if (now - lastFrameTime < MIN_FRAME_INTERVAL) {
                    return; // Drop frame to prevent queue buildup
                }
                lastFrameTime = now;

                try {
                    const blob = new Blob([arrayBuffer], { type: "image/jpeg" });
                    const bitmap = await createImageBitmap(blob);
                    this.frameCallback(bitmap);
                    // Don't close here - let the callback handle it to avoid race conditions
                } catch (err) {
                    console.error("DriverClient: frame decode/draw failed", err);
                }
            });
        } catch (error) {
            console.error("Error setting up frame listener:", error);
        }
    }

    stopCameraFeed() {
        try {
            if (this.socket) {
                this.socket.off("frame");
            }
        } catch (error) {
            console.error("Error in stopCameraFeed:", error);
        } finally {
            this.frameCallback = null;
        }
    }

    async startCamera(): Promise<void> {
        if (!this.socket || !this.socket.connected) {
            throw new Error("Socket is not initialized or not connected");
        }
        await this.emitWithResponse("start_camera");
    }

    isConnected(): boolean {
        return this.socket !== null && this.socket.connected === true;
    }

    async startRecording({ sample, filename }: { sample: string; filename: string }, timeoutMs: number = 30000): Promise<void> {
        return this.emitWithResponse("start_recording", { sample, filename }, timeoutMs);
    }

    async stopRecording(timeoutMs: number = 5000): Promise<void> {
        return this.emitWithResponse("stop_recording", null, timeoutMs);
    }

    waitForVideoData(timeoutMs: number | null = 5000): Promise<ArrayBuffer> {
        return new Promise((resolve, reject) => {
            if (!this.socket) {
                return reject(new Error("Socket is not initialized"));
            }

            let resolved = false;
            let timer: ReturnType<typeof setTimeout> | null = null;
            let eventListener: ((data: any) => void) | null = null;
            const startTime = Date.now();

            // Set up event listener - use 'on' instead of 'once' to catch late events
            eventListener = (data: any) => {
                if (resolved) return;
                
                const elapsed = Date.now() - startTime;
                console.log(`video_data event received after ${elapsed}ms`);
                
                resolved = true;
                
                // Clean up
                if (timer) clearTimeout(timer);
                if (this.socket && eventListener) {
                    this.socket.off("video_data", eventListener);
                }

                // Handle different response formats
                if (data.content) {
                    // Direct content or wrapped response
                    resolve(data.content);
                } else if (data instanceof ArrayBuffer) {
                    // Direct ArrayBuffer
                    resolve(data);
                } else if (data.response === true && data.content) {
                    // Wrapped response with response flag
                    resolve(data.content);
                } else {
                    reject(new Error(data.message || "Invalid video data format"));
                }
            };

            // Use 'on' instead of 'once' to catch events that arrive late
            // We'll manually remove it when resolved
            this.socket.on("video_data", eventListener);

            // Set timeout if provided
            if (timeoutMs !== null) {
                timer = setTimeout(() => {
                    if (!resolved) {
                        resolved = true;
                        const elapsed = Date.now() - startTime;
                        console.warn(`Video data timeout after ${elapsed}ms (${timeoutMs}ms limit)`);
                        if (this.socket && eventListener) {
                            this.socket.off("video_data", eventListener);
                        }
                        reject(new Error(`Video data timeout after ${timeoutMs}ms`));
                    }
                }, timeoutMs);
            }

            // Try requesting video data (driver might send it automatically after stopRecording)
            // Use a shorter timeout for the request so we have more time for the event
            const requestTimeout = timeoutMs === null ? 5000 : Math.min(timeoutMs * 0.5, 10000);
            console.log(`Requesting video data with ${requestTimeout}ms timeout, overall timeout: ${timeoutMs}ms`);
            
            this.emitWithResponse("get_video_data", null, requestTimeout)
                .then((response: any) => {
                    if (resolved) return;
                    
                    const elapsed = Date.now() - startTime;
                    console.log(`get_video_data response received after ${elapsed}ms`);
                    
                    if (response.content) {
                        resolved = true;
                        if (timer) clearTimeout(timer);
                        if (this.socket && eventListener) {
                            this.socket.off("video_data", eventListener);
                        }
                        resolve(response.content);
                    } else {
                        // No content in response, wait for event (listener already attached)
                        console.log("No content in response, waiting for video_data event...");
                    }
                })
                .catch((error) => {
                    const elapsed = Date.now() - startTime;
                    // Request timeout is expected - driver may send video_data event instead
                    // Don't reject here, let the event listener or overall timeout handle it
                    if (error.message.includes("timeout")) {
                        console.log(`get_video_data request timeout after ${elapsed}ms (expected), waiting for video_data event...`);
                    } else {
                        console.log(`get_video_data request failed after ${elapsed}ms, waiting for video_data event:`, error.message);
                    }
                });
        });
    }

    async startUpload({ urls, fileId }: { urls: string[]; fileId: string }, timeoutMs: number = 120000): Promise<void> {
        return this.emitWithResponse("start_upload", { urls, fileId }, timeoutMs);
    }

    setRecordingTimer(timer: ReturnType<typeof setInterval> | null) {
        if (this._recordingTimer) {
            clearInterval(this._recordingTimer);
        }
        this._recordingTimer = timer;
    }

    clearRecordingTimer() {
        if (this._recordingTimer) {
            clearInterval(this._recordingTimer);
            this._recordingTimer = null;
        }
    }

    waitForVideoDataAggressive(timeoutMs: number = 50000): Promise<ArrayBuffer> {
        return new Promise((resolve, reject) => {
            if (!this.socket) {
                return reject(new Error("Socket is not initialized"));
            }

            let resolved = false;
            let timer: ReturnType<typeof setTimeout> | null = null;
            let eventListener: ((data: any) => void) | null = null;
            let pollTimeout: ReturnType<typeof setTimeout> | null = null;
            const startTime = Date.now();
            let pollDelay = 200; // Start with 200ms for faster initial polling
            let pollCount = 0;

            // Set up event listener
            eventListener = (data: any) => {
                if (resolved) return;
                
                const elapsed = Date.now() - startTime;
                console.log(`video_data event received after ${elapsed}ms`);
                
                resolved = true;
                
                // Clean up
                if (timer) clearTimeout(timer);
                if (pollTimeout) clearTimeout(pollTimeout);
                if (this.socket && eventListener) {
                    this.socket.off("video_data", eventListener);
                }

                // Handle different response formats
                if (data.content) {
                    resolve(data.content);
                } else if (data instanceof ArrayBuffer) {
                    resolve(data);
                } else if (data.response === true && data.content) {
                    resolve(data.content);
                } else {
                    reject(new Error(data.message || "Invalid video data format"));
                }
            };

            // Listen for video_data events
            this.socket.on("video_data", eventListener);

            // Set overall timeout
            timer = setTimeout(() => {
                if (!resolved) {
                    resolved = true;
                    if (pollTimeout) clearTimeout(pollTimeout);
                    if (this.socket && eventListener) {
                        this.socket.off("video_data", eventListener);
                    }
                    reject(new Error(`Video data timeout after ${timeoutMs}ms`));
                }
            }, timeoutMs);

            // Optimized request function with faster timeout
            const requestVideoData = () => {
                if (resolved) return;
                
                this.emitWithResponse("get_video_data", null, 1500) // Reduced from 3000ms for faster retries
                    .then((response: any) => {
                        if (resolved) return;
                        
                        const elapsed = Date.now() - startTime;
                        console.log(`get_video_data response received after ${elapsed}ms`);
                        
                        if (response.content) {
                            resolved = true;
                            if (timer) clearTimeout(timer);
                            if (pollTimeout) clearTimeout(pollTimeout);
                            if (this.socket && eventListener) {
                                this.socket.off("video_data", eventListener);
                            }
                            resolve(response.content);
                        }
                    })
                    .catch((error) => {
                        // Don't reject on individual request failures, keep polling
                        // Only log non-timeout errors to reduce noise
                        if (!error.message.includes("timeout")) {
                            console.log("get_video_data request failed, will retry:", error.message);
                        }
                    });
            };

            // Start immediate request
            requestVideoData();
            
            // Adaptive polling: start fast (200ms), then exponential backoff up to 1000ms
            const scheduleNextPoll = () => {
                if (resolved) return;
                
                pollTimeout = setTimeout(() => {
                    if (!resolved) {
                        requestVideoData();
                        pollCount++;
                        // Exponential backoff: 200ms -> 400ms -> 800ms -> 1000ms (max)
                        pollDelay = Math.min(200 * Math.pow(2, Math.floor(pollCount / 2)), 1000);
                        scheduleNextPoll();
                    }
                }, pollDelay);
            };
            
            scheduleNextPoll();
        });
    }
}

export default DriverClient;

