import { useEffect, useState } from "react";
import { getBackendMessage } from "./services/api";

function App() {
  const [message, setMessage] = useState("Connecting to backend...");

  useEffect(() => {
    async function connectToBackend() {
      try {
        const data = await getBackendMessage();
        setMessage(data.message);
      } catch (error) {
        console.error("Backend connection error:", error);
        setMessage("Failed to connect to backend");
      }
    }

    connectToBackend();
  }, []);

  return (
    <div>
      <h1>Punch List Application</h1>
      <p>Backend Status: {message}</p>
    </div>
  );
}

export default App;