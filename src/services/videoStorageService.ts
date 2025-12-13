// Video Storage Service using IndexedDB
// Stores video blobs locally in the browser to avoid large API payloads

const DB_NAME = 'TestVideosDB';
const DB_VERSION = 1;
const STORE_NAME = 'videos';

/**
 * Open or create the IndexedDB database
 */
const openDatabase = (): Promise<IDBDatabase> => {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onerror = () => {
      reject(new Error('Failed to open IndexedDB'));
    };

    request.onsuccess = (event) => {
      resolve((event.target as IDBOpenDBRequest).result);
    };

    request.onupgradeneeded = (event) => {
      const db = (event.target as IDBOpenDBRequest).result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
  });
};

/**
 * Store a video blob in IndexedDB
 * @param videoId - Unique identifier for the video (e.g., "testId_video_timestamp_index")
 * @param blob - The video blob to store
 */
export const storeVideo = async (videoId: string, blob: Blob): Promise<void> => {
  try {
    const db = await openDatabase();
    const transaction = db.transaction([STORE_NAME], 'readwrite');
    const store = transaction.objectStore(STORE_NAME);
    
    return new Promise((resolve, reject) => {
      const putRequest = store.put(blob, videoId);
      
      putRequest.onsuccess = () => {
        resolve();
      };
      
      putRequest.onerror = () => {
        reject(new Error(`Failed to store video: ${videoId}`));
      };
    });
  } catch (error) {
    console.error('Error storing video:', error);
    throw error;
  }
};

/**
 * Retrieve a video blob from IndexedDB
 * @param videoId - The unique identifier for the video
 * @returns The video blob or null if not found
 */
export const getVideo = async (videoId: string): Promise<Blob | null> => {
  try {
    const db = await openDatabase();
    const transaction = db.transaction([STORE_NAME], 'readonly');
    const store = transaction.objectStore(STORE_NAME);
    
    return new Promise((resolve, reject) => {
      const getRequest = store.get(videoId);
      
      getRequest.onsuccess = () => {
        resolve(getRequest.result || null);
      };
      
      getRequest.onerror = () => {
        reject(new Error(`Failed to retrieve video: ${videoId}`));
      };
    });
  } catch (error) {
    console.error('Error retrieving video:', error);
    throw error;
  }
};

/**
 * Delete a single video from IndexedDB
 * @param videoId - The unique identifier for the video to delete
 */
export const deleteVideo = async (videoId: string): Promise<void> => {
  try {
    const db = await openDatabase();
    const transaction = db.transaction([STORE_NAME], 'readwrite');
    const store = transaction.objectStore(STORE_NAME);
    
    return new Promise((resolve, reject) => {
      const deleteRequest = store.delete(videoId);
      
      deleteRequest.onsuccess = () => {
        resolve();
      };
      
      deleteRequest.onerror = () => {
        reject(new Error(`Failed to delete video: ${videoId}`));
      };
    });
  } catch (error) {
    console.error('Error deleting video:', error);
    throw error;
  }
};

/**
 * Delete all videos for a specific test
 * @param testId - The test ID to delete videos for
 */
export const deleteVideosForTest = async (testId: string): Promise<void> => {
  try {
    const db = await openDatabase();
    const transaction = db.transaction([STORE_NAME], 'readwrite');
    const store = transaction.objectStore(STORE_NAME);
    
    return new Promise((resolve, reject) => {
      const getAllRequest = store.getAllKeys();
      
      getAllRequest.onsuccess = () => {
        const keys = getAllRequest.result as string[];
        const matchingKeys = keys.filter(key => key.startsWith(`${testId}_video_`));
        
        if (matchingKeys.length === 0) {
          resolve();
          return;
        }
        
        let completed = 0;
        let hasError = false;
        
        matchingKeys.forEach(key => {
          const deleteRequest = store.delete(key);
          deleteRequest.onsuccess = () => {
            completed++;
            if (completed === matchingKeys.length && !hasError) {
              resolve();
            }
          };
          deleteRequest.onerror = () => {
            hasError = true;
            reject(new Error(`Failed to delete video: ${key}`));
          };
        });
      };
      
      getAllRequest.onerror = () => {
        reject(new Error('Failed to retrieve video keys'));
      };
    });
  } catch (error) {
    console.error('Error deleting videos for test:', error);
    throw error;
  }
};

