import React, { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import {
  ArrowLeft,
  ChevronLeft as ChevronLeftIcon,
  ChevronRight,
  Maximize,
  Play,
  Pause,
} from "lucide-react";
import { fetchTestComments, updateTestComments } from "../services/api";
import { generateTestPDF, generateTestPDFPreview } from "../services/pdfGenerator";
import { getVideo } from "../services/videoStorageService";

interface TestData {
  diagnosticianName: string;
  testId: string;
  dateOfTest: string;
  testType: string;
  status: string;
  volume?: number;
  days?: number;
  delution?: number;
  videoUrl?: string[]; // Array of video URLs
  comments?: string; // Add this line
  apiId?: string; // Store the actual API numeric ID for reliable updates
}

// interface TestResult {
//   name: string;
//   result: string;
//   unit: string;
//   normalRange: string;
//   status: "normal" | "low" | "high";
//   position: number;
// }

const TestDetails = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const [testData, setTestData] = useState<TestData | null>(null);
  const [isEditingComments, setIsEditingComments] = useState(false);
  const [comments, setComments] = useState("");
  const [tempComments, setTempComments] = useState("");
  const [loadingComments, setLoadingComments] = useState(true);
  const [savingComments, setSavingComments] = useState(false);
  const [loadingDetails, setLoadingDetails] = useState(true);
  const [videos, setVideos] = useState<string[]>([]);
  const [currentVideoIndex, setCurrentVideoIndex] = useState(0);
  const [loadingVideos, setLoadingVideos] = useState(true);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const videoRef = React.useRef<HTMLVideoElement>(null);
  const objectUrlsRef = React.useRef<string[]>([]); // Store object URLs for cleanup
  const [pdfPreviewUrl, setPdfPreviewUrl] = useState<string>("");
  const [loadingPdf, setLoadingPdf] = useState(false);

  useEffect(() => {
    // Try to get test data from sessionStorage first, then from location.state
    const storedData = sessionStorage.getItem("testDetails");
    if (storedData) {
      setTestData(JSON.parse(storedData));
      // Clear the sessionStorage after reading
      sessionStorage.removeItem("testDetails");
    } else {
      const locationData = location.state as TestData;
      if (locationData) {
        setTestData(locationData);
        // If apiId is already in locationData, we can use it immediately
        // Otherwise, it will be set when we fetch full details
      } else {
        navigate("/all-tests");
      }
    }
  }, [location.state, navigate]);

  // Fetch test parameters/metadata from API
  useEffect(() => {
    const loadFullDetailsParameters = async () => {
      if (testData?.testId) {
        try {
          setLoadingDetails(true);
          const testIdStr = String(testData.testId);
          let id = testIdStr;

          // Handle numeric IDs first, then prefixes (matching updateTestComments logic)
          if (/^\d+$/.test(testIdStr)) {
            // Already a pure numeric string - use directly (this is the API ID)
            id = testIdStr;
          } else if (testIdStr.startsWith("TEST-")) {
            // Format: "TEST-000001" -> extract "1"
            id = testIdStr.replace("TEST-", "").replace(/^0+/, "") || "1";
          } else if (testIdStr.startsWith("TST-")) {
            // Format: "TST-001" -> extract "1"
            id = testIdStr.replace("TST-", "").replace(/^0+/, "") || "1";
          }

          console.log(
            `🔍 Fetching test parameters for test ID: ${testIdStr} (API ID: ${id})`
          );

          // Fetch test details/parameters
          const response = await fetch(
            `https://68e89221f2707e6128cb466c.mockapi.io/api/v1/parameters/${id}`
          );

          if (response.ok) {
            const fullData = await response.json();
            setTestData((prev) => ({
              ...prev!,
              volume: fullData.volume,
              days: fullData.days,
              delution: fullData.delution,
              videoUrl: fullData.videoUrl || [], // Include videoUrl from API, default to empty array if null/undefined
              comments: fullData.comments || "", // Include comments from API
              apiId: String(fullData.id), // Store/update the actual API ID for reliable updates
            }));

            console.log("📄 Test parameters loaded:", {
              volume: fullData.volume,
              days: fullData.days,
              delution: fullData.delution,
              videoUrl: fullData.videoUrl,
            });
          } else {
            console.error("Failed to fetch test parameters:", response.status);
          }
        } catch (error) {
          console.error("Failed to load test parameters:", error);
        } finally {
          setLoadingDetails(false);
        }
      }
    };

    loadFullDetailsParameters();
  }, [testData?.testId]);

  // Fetch videos from API
  useEffect(() => {
    const loadVideoDetails = async () => {
      if (!testData?.testId) {
        setVideos([]);
        setLoadingVideos(false);
        return;
      }

      try {
        setLoadingVideos(true);
        const testIdStr = String(testData.testId);

        // Wait if videoUrl is not yet loaded from API (undefined means still loading)
        if (testData.videoUrl === undefined) {
          console.log(`⏳ Waiting for videoUrl to load for test: ${testIdStr}`);
          // Keep loading state - don't set to false yet
          return;
        }

        // Handle null case - API returned null, treat as empty array
        if (testData.videoUrl === null) {
          console.log(`ℹ️ videoUrl is null for test: ${testIdStr} - treating as no videos`);
          setVideos([]);
          setLoadingVideos(false);
          return;
        }

        // Normalize videoUrl - handle both array and string formats
        let videoUrlArray: string[] = [];
        
        if (Array.isArray(testData.videoUrl)) {
          videoUrlArray = testData.videoUrl;
        } else if (typeof testData.videoUrl === 'string') {
          // Handle case where API returns a single string or JSON string
          try {
            const parsed = JSON.parse(testData.videoUrl);
            videoUrlArray = Array.isArray(parsed) ? parsed : [testData.videoUrl];
          } catch {
            videoUrlArray = testData.videoUrl ? [testData.videoUrl] : [];
          }
        }

        console.log(`🔍 Video URL data for test ${testIdStr}:`, {
          raw: testData.videoUrl,
          type: typeof testData.videoUrl,
          isArray: Array.isArray(testData.videoUrl),
          normalizedArray: videoUrlArray,
          arrayLength: videoUrlArray.length
        });

        // Check if videoUrl is available from the API
        if (videoUrlArray.length > 0) {
          console.log(`🎥 Loading videos for test: ${testIdStr}`);
          console.log(
            `✅ Found ${videoUrlArray.length} video references:`,
            videoUrlArray
          );

          // Process video references - handle both local:// and external URLs
          const videoUrls: string[] = [];
          
          for (const videoRef of videoUrlArray) {
            // Ensure videoRef is a string and handle null/undefined
            const ref = String(videoRef || '').trim();
            
            if (!ref) {
              console.warn(`⚠️ Skipping empty video reference`);
              continue; // Skip empty references
            }
            
            if (ref.startsWith('local://')) {
              // Extract videoId from local://{videoId} format
              const videoId = ref.replace('local://', '');
              
              console.log(`🔍 Attempting to retrieve video from IndexedDB:`, {
                fullReference: ref,
                extractedVideoId: videoId,
                testId: testIdStr,
                videoIdFormat: videoId.includes('_video_') ? 'matches expected format' : 'unexpected format'
              });
              
              try {
                // Retrieve video blob from IndexedDB
                const videoBlob = await getVideo(videoId);
                
                if (videoBlob) {
                  // Create object URL from blob
                  const objectUrl = URL.createObjectURL(videoBlob);
                  videoUrls.push(objectUrl);
                  objectUrlsRef.current.push(objectUrl); // Track for cleanup
                  console.log(`✅ Retrieved video from IndexedDB: ${videoId} (size: ${videoBlob.size} bytes)`);
                } else {
                  console.warn(`⚠️ Video not found in IndexedDB: ${videoId}`);
                  console.warn(`   This might happen if videos were recorded on a different browser/device`);
                  console.warn(`   VideoId format: ${videoId}`);
                  console.warn(`   Expected format: ${testIdStr}_video_timestamp_index`);
                  // Skip missing videos - don't break the flow
                }
              } catch (error) {
                console.error(`❌ Error retrieving video ${videoId}:`, error);
                // Skip failed videos - continue with others
              }
            } else {
              // External URL - use as-is
              videoUrls.push(ref);
              console.log(`✅ Using external video URL: ${ref}`);
            }
          }

          setVideos(videoUrls);
          
          if (videoUrls.length === 0) {
            console.warn(`⚠️ No videos could be loaded for test: ${testIdStr}`);
            console.warn(`   Video references found: ${videoUrlArray.length}, but none could be loaded`);
            console.warn(`   References:`, videoUrlArray);
          } else {
            console.log(`✅ Successfully loaded ${videoUrls.length} video(s) for test: ${testIdStr}`);
          }
        } else {
          // videoUrlArray is empty - no videos in API
          console.log(`ℹ️ No video URLs found in API for test: ${testIdStr}`);
          console.log(`   videoUrl value:`, testData.videoUrl);
          console.log(`   videoUrl type:`, typeof testData.videoUrl);
          console.log(`   videoUrl is array:`, Array.isArray(testData.videoUrl));
          console.log(`   normalized array length:`, videoUrlArray.length);
          setVideos([]);
        }
      } catch (error) {
        console.error("Failed to load video details:", error);
        setVideos([]);
      } finally {
        setLoadingVideos(false);
      }
    };

    loadVideoDetails();

    // Cleanup: Revoke object URLs when component unmounts or videos change
    return () => {
      objectUrlsRef.current.forEach(url => {
        URL.revokeObjectURL(url);
      });
      objectUrlsRef.current = [];
    };
  }, [testData?.testId, testData?.videoUrl]);

  // Fetch comments when testData is available
  useEffect(() => {
    if (testData?.comments !== undefined) {
      setComments(testData.comments || "");
      setTempComments(testData.comments || "");
      setLoadingComments(false);
    } else if (testData?.testId) {
      // Fallback to fetching if comments not in testData
      const loadComments = async () => {
        try {
          setLoadingComments(true);
          const fetchedComments = await fetchTestComments(testData.testId);
          setComments(fetchedComments || "");
          setTempComments(fetchedComments || "");
        } catch (error) {
          console.error("Failed to load comments:", error);
          setComments("");
          setTempComments("");
        } finally {
          setLoadingComments(false);
        }
      };
      loadComments();
    }
  }, [testData]);

  // Generate PDF preview when testData and comments are ready
  useEffect(() => {
    const generatePreview = async () => {
      if (!testData || loadingDetails || loadingComments) return;
      
      try {
        setLoadingPdf(true);
        // Cleanup old blob URL before creating new one
        if (pdfPreviewUrl) {
          URL.revokeObjectURL(pdfPreviewUrl);
        }
        const previewUrl = generateTestPDFPreview(testData, {
          comments: comments || undefined,
        });
        setPdfPreviewUrl(previewUrl);
      } catch (error) {
        console.error("Error generating PDF preview:", error);
        setPdfPreviewUrl("");
      } finally {
        setLoadingPdf(false);
      }
    };

    generatePreview();
  }, [testData, comments, loadingDetails, loadingComments]);

  // Cleanup PDF blob URL on unmount
  useEffect(() => {
    return () => {
      if (pdfPreviewUrl) {
        URL.revokeObjectURL(pdfPreviewUrl);
      }
    };
  }, [pdfPreviewUrl]);

  // If no test data, redirect back
  if (!testData) {
    return null;
  }

  const handleBack = () => {
    navigate("/all-tests");
  };

  const handleEditClick = () => {
    setIsEditingComments(true);
    setTempComments(comments);
  };

  const handleSaveComments = async () => {
    if (!testData?.testId) {
      alert("Error: Test ID is missing. Cannot save comments.");
      return;
    }

    try {
      setSavingComments(true);
      
      // Use apiId if available (most reliable), otherwise try to extract from testId
      let idToUse = testData.apiId;
      
      // If apiId is not available, we need to fetch it first or extract it
      if (!idToUse) {
        console.warn("⚠️ apiId not available, attempting to extract from testId or fetch it");
        
        // Try to extract numeric ID from testId
        const testIdStr = String(testData.testId);
        if (/^\d+$/.test(testIdStr)) {
          idToUse = testIdStr;
        } else if (testIdStr.startsWith("TEST-")) {
          idToUse = testIdStr.replace("TEST-", "").replace(/^0+/, "") || "1";
        } else if (testIdStr.startsWith("TST-")) {
          idToUse = testIdStr.replace("TST-", "").replace(/^0+/, "") || "1";
        } else {
          // User-provided string testId - we need the numeric ID
          // Try to fetch it by searching for the test
          throw new Error(
            `Cannot save comments: Test ID "${testData.testId}" is not a valid API ID. ` +
            `The numeric API ID is required. Please refresh the page and try again.`
          );
        }
      }
      
      console.log("💾 Saving comments:", {
        testId: testData.testId,
        apiId: testData.apiId,
        idToUse: idToUse,
        commentsLength: tempComments.length
      });
      
      await updateTestComments(idToUse, tempComments);
      
      // Update local state
      setComments(tempComments);
      
      // Also update testData to keep it in sync
      setTestData((prev) => ({
        ...prev!,
        comments: tempComments,
      }));
      
      setIsEditingComments(false);
      
      console.log("✅ Comments saved successfully");
    } catch (error) {
      console.error("❌ Failed to save comments:", error);
      const errorMessage = error instanceof Error ? error.message : "Unknown error occurred";
      alert(`Failed to save comments: ${errorMessage}\n\nPlease try again or contact support if the problem persists.`);
    } finally {
      setSavingComments(false);
    }
  };

  const handleCancelEdit = () => {
    setTempComments(comments);
    setIsEditingComments(false);
  };

  const handlePreviousVideo = () => {
    setCurrentVideoIndex((prev) => (prev > 0 ? prev - 1 : videos.length - 1));
    setIsPlaying(false);
  };

  const handleNextVideo = () => {
    setCurrentVideoIndex((prev) => (prev < videos.length - 1 ? prev + 1 : 0));
    setIsPlaying(false);
  };

  const togglePlayPause = () => {
    if (videoRef.current) {
      if (isPlaying) {
        videoRef.current.pause();
      } else {
        videoRef.current.play();
      }
      setIsPlaying(!isPlaying);
    }
  };

  const toggleFullscreen = () => {
    if (videoRef.current) {
      if (!isFullscreen) {
        if (videoRef.current.requestFullscreen) {
          videoRef.current.requestFullscreen();
        }
      } else {
        if (document.exitFullscreen) {
          document.exitFullscreen();
        }
      }
      setIsFullscreen(!isFullscreen);
    }
  };

  const handleVideoClick = (index: number) => {
    setCurrentVideoIndex(index);
    setIsPlaying(false);
  };

  const handleDownloadPDF = () => {
    if (!testData) {
      alert("Test data is not available. Please try again.");
      return;
    }

    try {
      generateTestPDF(testData, {
        comments: comments || undefined,
      });
    } catch (error) {
      console.error("Error generating PDF:", error);
      alert("Failed to generate PDF. Please try again.");
    }
  };

  return (
    <div className="p-6 min-h-screen">
      <div className="max-w-6xl mx-auto">
        {/* Back Button */}
        <div className="mb-6">
          <button
            onClick={handleBack}
            className="flex items-center text-gray-600 hover:text-gray-800 transition-colors px-4 py-3 rounded-lg hover:bg-gray-100"
          >
            <ArrowLeft size={16} className="mr-2" />
            Back
          </button>
        </div>

        {/* Main Content */}
        <div className="bg-washed-white p-8 rounded-lg">
          <div className="flex flex-col gap-12">
            {/* Header */}
            <div className="flex justify-between items-start">
              <div>
                <h1 className="text-2xl font-semibold text-[#0c0c0d] mb-2">
                  Semen Test Results
                </h1>
                <p className="text-[#353b40] text-lg">2 Nov 2025, 4:03pm</p>
              </div>
              <div className="bg-white px-3 py-2 rounded-lg">
                <span className="text-base text-gray-900">
                  {testData.status}
                </span>
              </div>
            </div>

            {/* Test Info Cards */}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              <div className="p-6 rounded-lg bg-white">
                <p className="text-[#353b40] text-base mb-2">
                  Laboratory Scientist
                </p>
                <p className="text-black text-base">
                  {loadingDetails ? "Loading..." : testData.diagnosticianName}
                </p>
              </div>
              <div className="p-6 rounded-lg bg-white">
                <p className="text-gray-800 text-base mb-2">Test ID</p>
                <p className="text-black text-base">
                  {loadingDetails ? "Loading..." : testData.testId}
                </p>
              </div>
              <div className="p-6 rounded-lg bg-white">
                <p className="text-gray-800 text-base mb-2">Volume</p>
                <p className="text-black text-base">
                  {loadingDetails
                    ? "Loading..."
                    : `${testData.volume || "N/A"} mL`}
                </p>
              </div>
              <div className="p-6 rounded-lg bg-white">
                <p className="text-gray-800 text-base mb-2">
                  Days Since Ejaculation
                </p>
                <p className="text-black text-base">
                  {loadingDetails
                    ? "Loading..."
                    : `${testData.days || "N/A"} days`}
                </p>
              </div>
              <div className="p-6 rounded-lg bg-white">
                <p className="text-gray-800 text-base mb-2">Dilution</p>
                <p className="text-black text-base">
                  {loadingDetails ? "Loading..." : testData.delution || "N/A"}
                </p>
              </div>
              <div className="p-6 rounded-lg bg-white">
                <p className="text-gray-800 text-base mb-2">Test Type</p>
                <p className="text-black text-base">
                  {loadingDetails ? "Loading..." : testData.testType}
                </p>
              </div>
            </div>

            {/* Video Slideshow */}
            {(videos.length > 0 || loadingVideos || (testData?.videoUrl && testData.videoUrl.length > 0)) && (
              <div className="bg-white p-6 rounded-lg shadow-sm" data-video-section>
                <div className="flex justify-between items-center mb-4">
                  <h2 className="text-xl font-semibold text-gray-900">
                    Test Videos
                  </h2>
                  {videos.length > 0 && (
                    <span className="text-sm text-gray-500 bg-gray-100 px-3 py-1 rounded-full">
                      {videos.length} {videos.length === 1 ? "video" : "videos"}
                    </span>
                  )}
                </div>

                {loadingVideos ? (
                  <div className="flex items-center justify-center py-12 bg-gray-50 rounded-lg">
                    <div className="text-center">
                      <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-green-check mx-auto mb-3"></div>
                      <span className="text-gray-500">Loading videos...</span>
                    </div>
                  </div>
                ) : videos.length > 0 ? (
                  <div className="space-y-4">
                    {/* Main Video Player */}
                    <div className="relative bg-black rounded-lg overflow-hidden">
                      <video
                        ref={videoRef}
                        src={videos[currentVideoIndex]}
                        controls
                        className="w-full rounded-lg"
                        style={{ maxHeight: "500px" }}
                        onPlay={() => setIsPlaying(true)}
                        onPause={() => setIsPlaying(false)}
                      />

                      {/* Custom Controls Overlay */}
                      <div className="absolute bottom-4 left-4 right-4 flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <button
                            onClick={togglePlayPause}
                            className="bg-white/90 hover:bg-white text-gray-900 p-2 rounded-full transition-all shadow-lg"
                            title={isPlaying ? "Pause" : "Play"}
                          >
                            {isPlaying ? (
                              <Pause size={20} />
                            ) : (
                              <Play size={20} />
                            )}
                          </button>
                        </div>

                        <button
                          onClick={toggleFullscreen}
                          className="bg-white/90 hover:bg-white text-gray-900 p-2 rounded-full transition-all shadow-lg"
                          title="Fullscreen"
                        >
                          <Maximize size={20} />
                        </button>
                      </div>

                      {/* Video Counter Badge */}
                      <div className="absolute top-4 right-4 bg-black/70 text-white px-3 py-1 rounded-full text-sm font-medium">
                        {currentVideoIndex + 1} / {videos.length}
                      </div>
                    </div>

                    {/* Navigation Controls */}
                    {videos.length > 1 && (
                      <div className="flex items-center justify-between gap-4">
                        <button
                          onClick={handlePreviousVideo}
                          disabled={currentVideoIndex === 0}
                          className="flex items-center gap-2 px-5 py-2.5 bg-gray-100 hover:bg-gray-200 disabled:bg-gray-50 disabled:text-gray-400 text-gray-700 rounded-lg transition-colors font-medium disabled:cursor-not-allowed"
                        >
                          <ChevronLeftIcon size={20} />
                          Previous
                        </button>

                        <div className="flex items-center gap-2">
                          <span className="text-sm text-gray-500">Video</span>
                          <span className="text-lg font-semibold text-gray-900">
                            {currentVideoIndex + 1}
                          </span>
                          <span className="text-sm text-gray-500">of</span>
                          <span className="text-lg font-semibold text-gray-900">
                            {videos.length}
                          </span>
                        </div>

                        <button
                          onClick={handleNextVideo}
                          disabled={currentVideoIndex === videos.length - 1}
                          className="flex items-center gap-2 px-5 py-2.5 bg-green-check hover:bg-teal-700 disabled:bg-gray-50 disabled:text-gray-400 text-white rounded-lg transition-colors font-medium disabled:cursor-not-allowed"
                        >
                          Next
                          <ChevronRight size={20} />
                        </button>
                      </div>
                    )}

                    {/* Video Thumbnails Grid */}
                    {videos.length > 1 && (
                      <div className="pt-4 border-t border-gray-200">
                        <h3 className="text-sm font-medium text-gray-700 mb-3">
                          All Videos
                        </h3>
                        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3">
                          {videos.map((video, index) => (
                            <button
                              key={index}
                              onClick={() => handleVideoClick(index)}
                              className={`relative rounded-lg overflow-hidden aspect-video border-2 transition-all ${
                                currentVideoIndex === index
                                  ? "border-green-check shadow-lg scale-105"
                                  : "border-gray-200 hover:border-gray-300 hover:shadow-md"
                              }`}
                            >
                              <video
                                src={video}
                                className="w-full h-full object-cover"
                                preload="metadata"
                              />
                              <div
                                className={`absolute inset-0 flex items-center justify-center ${
                                  currentVideoIndex === index
                                    ? "bg-green-check/20"
                                    : "bg-black/30 hover:bg-black/20"
                                }`}
                              >
                                {currentVideoIndex === index ? (
                                  <div className="bg-green-check text-white rounded-full p-2">
                                    <Play size={16} fill="currentColor" />
                                  </div>
                                ) : (
                                  <div className="bg-white/90 text-gray-900 rounded-full p-2">
                                    <Play size={16} />
                                  </div>
                                )}
                              </div>
                              <div className="absolute bottom-1 right-1 bg-black/70 text-white text-xs px-1.5 py-0.5 rounded">
                                {index + 1}
                              </div>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Video Info */}
                    <div className="bg-gray-50 p-4 rounded-lg">
                      <div className="flex items-start justify-between">
                        <div>
                          <p className="text-sm font-medium text-gray-900">
                            Recording {currentVideoIndex + 1}
                          </p>
                          <p className="text-xs text-gray-500 mt-1">
                            Test ID: {testData.testId}
                          </p>
                        </div>
                        <a
                          href={videos[currentVideoIndex]}
                          download={`${testData.testId}_video_${
                            currentVideoIndex + 1
                          }.webm`}
                          className="text-sm text-green-check hover:text-teal-700 font-medium underline"
                        >
                          Download
                        </a>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center justify-center py-12 bg-gray-50 rounded-lg">
                    <div className="text-center">
                      <p className="text-gray-500 mb-2">No videos available</p>
                      <p className="text-sm text-gray-400">
                        {testData?.videoUrl && testData.videoUrl.length > 0
                          ? "Videos may have been recorded on a different device or browser."
                          : "No video references found for this test."}
                      </p>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Additional Comments */}
            <div className="bg-white p-6 rounded-lg">
              <div className="flex justify-between items-start">
                <div className="flex-1">
                  <p className="text-[#353b40] text-base mb-2">
                    Additional comments
                  </p>
                  {loadingComments ? (
                    <p className="text-gray-400 text-base italic">
                      Loading comments...
                    </p>
                  ) : isEditingComments ? (
                    <div className="space-y-3">
                      <textarea
                        value={tempComments}
                        onChange={(e) => setTempComments(e.target.value)}
                        className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-green-check text-[#0c0c0d] text-base resize-none"
                        rows={4}
                        placeholder="Enter additional comments..."
                        disabled={savingComments}
                      />
                      <div className="flex gap-2">
                        <button
                          onClick={handleSaveComments}
                          disabled={savingComments}
                          className="bg-green-check text-white px-4 py-2 rounded-lg hover:bg-green-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                          {savingComments ? "Saving..." : "Save"}
                        </button>
                        <button
                          onClick={handleCancelEdit}
                          disabled={savingComments}
                          className="bg-gray-300 text-gray-700 px-4 py-2 rounded-lg hover:bg-gray-400 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : (
                    <p className="text-[#0c0c0d] text-base">{comments}</p>
                  )}
                </div>
                {!isEditingComments && (
                  <button
                    onClick={handleEditClick}
                    className="text-[#353b40] underline ml-4 hover:text-gray-900 transition-colors"
                  >
                    Edit
                  </button>
                )}
              </div>
            </div>

            {/* Download Button with Video Previews */}
            <div className="flex items-center gap-4 flex-wrap">
              {/* Video Previews */}
              {videos.length > 0 && (
                <div className="flex items-center gap-2">
                  <span className="text-sm text-gray-600 font-medium">Videos:</span>
                  <div className="flex gap-2">
                    {videos.map((video, index) => (
                      <div
                        key={index}
                        className="relative group cursor-pointer"
                        onClick={(e) => {
                          e.stopPropagation();
                          setCurrentVideoIndex(index);
                          // Scroll to video player section
                          const videoSection = document.querySelector('[data-video-section]');
                          if (videoSection) {
                            videoSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
                          }
                        }}
                      >
                        <video
                          src={video}
                          className="w-16 h-12 object-cover rounded border-2 border-gray-200 hover:border-green-check transition-colors"
                          preload="metadata"
                          muted
                        />
                        <div className="absolute inset-0 bg-black/0 group-hover:bg-black/20 rounded transition-colors flex items-center justify-center">
                          <div className="opacity-0 group-hover:opacity-100 transition-opacity">
                            <Play size={16} className="text-white" fill="white" />
                          </div>
                        </div>
                        <div className="absolute bottom-0 right-0 bg-black/70 text-white text-xs px-1 rounded-tl">
                          {index + 1}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              
              {/* Download Button */}
              <button
                onClick={handleDownloadPDF}
                className="bg-[#027b5d] text-[#eefffb] px-4 py-2 rounded-lg hover:bg-[#026b4d] transition-colors"
              >
                Download Results
              </button>
            </div>

            {/* PDF Preview */}
            <div className="bg-white p-6 rounded-lg">
              <h2 className="text-xl font-semibold text-gray-900 mb-4">
                PDF Preview
              </h2>
              {loadingPdf ? (
                <div className="flex items-center justify-center py-12 bg-gray-50 rounded-lg">
                  <div className="text-center">
                    <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-green-check mx-auto mb-3"></div>
                    <span className="text-gray-500">Generating PDF preview...</span>
                  </div>
                </div>
              ) : pdfPreviewUrl ? (
                <div className="border border-gray-300 rounded-lg overflow-hidden">
                  <iframe
                    src={pdfPreviewUrl}
                    className="w-full"
                    style={{ height: '800px' }}
                    title="PDF Preview"
                  />
                </div>
              ) : (
                <div className="py-12 bg-gray-50 rounded-lg text-center text-gray-500">
                  Failed to generate PDF preview
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default TestDetails;
