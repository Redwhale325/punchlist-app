const API_BASE_URL = import.meta.env.VITE_API_BASE_URL;

export async function getBackendMessage() {
  const response = await fetch(`${API_BASE_URL}/`);

  if (!response.ok) {
    throw new Error("Failed to connect to the backend");
  }

  return response.json();
}