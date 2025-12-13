// MockAPI endpoint
const API_BASE_URL = "https://68e89221f2707e6128cb466c.mockapi.io/api/v1";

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
}

interface ApiParameter {
  id: string;
  name: string;
  volume: number;
  days: number;
  delution: number;
  testId?: string;
  comments?: string;
  dateOfTest?: string;
  testType?: string;
  status?: string;
  video?: string;
  videoUrl?: string[]; // Array of video URLs
}

// Function to fetch all test data
export const fetchTestData = async (): Promise<TestData[]> => {
  try {
    const response = await fetch(`${API_BASE_URL}/parameters`);

    if (!response.ok) {
      throw new Error("Failed to fetch test data");
    }

    const data: ApiParameter[] = await response.json();

    // Return raw data as-is from API
    return data.map((item) => ({
      diagnosticianName: item.name,
      testId: item.testId || item.id,
      dateOfTest: item.dateOfTest || new Date().toLocaleDateString(),
      testType: item.testType || "All parameters",
      status: item.status || "Completed",
      volume: item.volume,
      days: item.days,
      delution: item.delution,
      comments: item.comments || "",
      apiId: String(item.id), // Always include the numeric API ID for reliable updates
    }));
  } catch (error) {
    console.error("Error fetching test data:", error);
    throw error;
  }
};

// Function to fetch single test details
export const fetchTestDetails = async (testId: string): Promise<TestData> => {
  try {
    // Extract the ID from the testId (e.g., "TEST-000001" -> "1")
    const id = testId.replace("TEST-", "").replace(/^0+/, "");
    const response = await fetch(`${API_BASE_URL}/parameters/${id}`);

    if (!response.ok) {
      throw new Error("Failed to fetch test details");
    }

    const item: ApiParameter = await response.json();
    
    console.log("📥 Fetched test details from API:", {
      testId: testId,
      apiId: id,
      videoUrl: item.videoUrl,
      videoUrlType: typeof item.videoUrl,
      isArray: Array.isArray(item.videoUrl),
      videoUrlLength: Array.isArray(item.videoUrl) ? item.videoUrl.length : 'not an array'
    });

    // Transform the API data to match our TestData structure
    const transformedData = {
      diagnosticianName: item.name,
      testId: item.testId || item.id,
      dateOfTest: item.dateOfTest || new Date().toLocaleDateString(),
      testType: item.testType || "All parameters",
      status: item.status || "Completed",
      volume: item.volume,
      days: item.days,
      delution: item.delution,
      videoUrl: item.videoUrl || [], // Include videoUrl from API
    };
    
    console.log("📥 Transformed test details:", {
      ...transformedData,
      videoUrlInfo: {
        count: Array.isArray(transformedData.videoUrl) ? transformedData.videoUrl.length : 0,
        isArray: Array.isArray(transformedData.videoUrl),
        references: transformedData.videoUrl
      }
    });
    
    return transformedData;
  } catch (error) {
    console.error("Error fetching test details:", error);
    throw error;
  }
};

// Function to create a new test
export const createTest = async (
  testData: Partial<TestData>
): Promise<TestData> => {
  try {
    // Transform TestData to ApiParameter format with actual data
    const parameterData = {
      name: testData.diagnosticianName || "",
      testId: testData.testId || "",
      volume: testData.volume || 0,
      days: testData.days || 0,
      delution: testData.delution || 0,
      dateOfTest: testData.dateOfTest || new Date().toLocaleDateString(),
      testType: testData.testType || "All parameters",
      status: testData.status || "Completed",
      videoUrl: testData.videoUrl || [], // Include video URLs array
      comments: testData.comments || "", // Include comments
    };

    console.log("📤 Posting to API:", `${API_BASE_URL}/parameters`);
    console.log("📤 Video URL data being sent:", {
      videoUrl: parameterData.videoUrl,
      isArray: Array.isArray(parameterData.videoUrl),
      arrayLength: parameterData.videoUrl.length,
      type: typeof parameterData.videoUrl,
      allReferences: parameterData.videoUrl,
      allStartWithLocal: Array.isArray(parameterData.videoUrl) 
        ? parameterData.videoUrl.every((ref: string) => typeof ref === 'string' && ref.startsWith('local://'))
        : false
    });
    console.log("📤 Full parameter data:", parameterData);

    const response = await fetch(`${API_BASE_URL}/parameters`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(parameterData),
    });

    if (!response.ok) {
      const errorText = await response.text().catch(() => "No error details");
      console.error(`API Error ${response.status}:`, errorText);
      throw new Error(
        `Failed to create test: ${response.status} ${response.statusText}`
      );
    }

    const item: ApiParameter = await response.json();
    console.log("📥 API Response received:", item);
    console.log("📥 Video URL data from API response:", {
      videoUrl: item.videoUrl,
      isArray: Array.isArray(item.videoUrl),
      arrayLength: Array.isArray(item.videoUrl) ? item.videoUrl.length : 'not an array',
      type: typeof item.videoUrl,
      allReferences: item.videoUrl,
      allStartWithLocal: Array.isArray(item.videoUrl) 
        ? item.videoUrl.every((ref: string) => typeof ref === 'string' && ref.startsWith('local://'))
        : false
    });

    // Transform the API response back to TestData structure
    const transformedData = {
      diagnosticianName: item.name,
      testId: item.testId || `TEST-${String(item.id).padStart(6, "0")}`,
      dateOfTest: item.dateOfTest || new Date().toLocaleDateString(),
      testType: item.testType || "All parameters",
      status: item.status || "Completed",
      volume: item.volume,
      days: item.days,
      delution: item.delution,
      videoUrl: item.videoUrl || [], // Include video URLs in response
      comments: item.comments || "", // Include comments in response
    };
    
    console.log("📥 Transformed test data:", {
      ...transformedData,
      videoUrlInfo: {
        count: Array.isArray(transformedData.videoUrl) ? transformedData.videoUrl.length : 0,
        isArray: Array.isArray(transformedData.videoUrl),
        references: transformedData.videoUrl
      }
    });
    
    return transformedData;
  } catch (error) {
    console.error("Error creating test:", error);
    if (error instanceof TypeError && error.message.includes("fetch")) {
      throw new Error("Network error: Unable to connect to the server");
    }
    throw error;
  }
};

// Function to update test comments
export const updateTestComments = async (
  testId: string,
  comments: string
): Promise<void> => {
  try {
    // Convert to string if needed
    const testIdStr = String(testId);

    // Extract the ID from the testId
    // Priority: Use numeric ID directly if it's already a number
    let id = testIdStr;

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
    // If it's a user-provided string (doesn't match above), id stays as testIdStr
    // This may fail, but it's a fallback

    console.log("Updating comments for testId:", testIdStr, "-> API ID:", id);
    const response = await fetch(`${API_BASE_URL}/parameters/${id}`, {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ comments }),
    });

    if (!response.ok) {
      let errorMessage = `Failed to update comments: ${response.status} ${response.statusText}`;
      
      if (response.status === 404) {
        errorMessage = `Test not found (404). The test ID "${testIdStr}" (API ID: ${id}) does not exist in the database.`;
      } else {
        // Try to get more details from the response
        try {
          const errorText = await response.text();
          if (errorText) {
            errorMessage = `Failed to update comments: ${errorText}`;
          }
        } catch (e) {
          // If we can't read the error text, use the status message
        }
      }
      
      throw new Error(errorMessage);
    }

    console.log("Comments updated successfully for testId:", testIdStr);
  } catch (error) {
    console.error("Error updating comments:", error);
    throw error;
  }
};

// Function to fetch test comments
export const fetchTestComments = async (testId: string): Promise<string> => {
  try {
    // Convert to string if needed
    const testIdStr = String(testId);

    // Extract the ID from the testId (e.g., "TEST-000001" -> "1")
    let id = testIdStr;

    // If testId starts with "TEST-" or "TST-", extract the number
    if (testIdStr.startsWith("TEST-")) {
      id = testIdStr.replace("TEST-", "").replace(/^0+/, "") || "1";
    } else if (testIdStr.startsWith("TST-")) {
      id = testIdStr.replace("TST-", "").replace(/^0+/, "") || "1";
    }

    console.log("Fetching comments for testId:", testIdStr, "-> API ID:", id);
    const response = await fetch(`${API_BASE_URL}/parameters/${id}`);

    if (!response.ok) {
      // 404 means the test doesn't exist yet - this is expected for new tests
      if (response.status === 404) {
        console.log(
          `Test ${testIdStr} not found in API (404) - will use default comments`
        );
        return "";
      }

      // For other errors, log but don't throw
      console.warn(
        `API response not OK for testId ${testIdStr}:`,
        response.status,
        response.statusText
      );
      return "";
    }

    const item: ApiParameter = await response.json();
    console.log("Fetched item:", item);
    return item.comments || "";
  } catch (error) {
    // Network errors or JSON parse errors - log but don't crash
    if (error instanceof TypeError && error.message.includes("fetch")) {
      console.warn(
        `Network error fetching comments for testId ${testId} - will use defaults`
      );
    } else {
      console.warn(`Error fetching comments for testId ${testId}:`, error);
    }
    // Return empty string instead of throwing to prevent UI breaks
    return "";
  }
};

export type { TestData, ApiParameter };
