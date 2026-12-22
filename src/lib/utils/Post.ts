import { getIdToken } from "../firestoreClient/auth";
import API from "./axiosConfig";

export const Post = async <R>(
  mapUrl: string,
  postData: any = {},
  callAgain: boolean = true
): Promise<R> => {
  try {
    const token = await getIdToken();
    const response = await API.post(
      `/api${mapUrl}`,
      { ...postData },
      { headers: { Authorization: `Bearer ${token}` } }
    );
    return response.data;
  } catch (error) {
    if (!callAgain) throw error;
    // The one retry asks for a new token, in case the cached one was
    // refused; getIdToken limits how often that really reaches Google.
    const token = await getIdToken(true);
    const response = await API.post(
      `/api${mapUrl}`,
      { ...postData },
      { headers: { Authorization: `Bearer ${token}` } }
    );
    return response.data;
  }
};
