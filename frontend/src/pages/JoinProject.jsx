import { useEffect, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { BASE_URL } from "../api/client";
import "./JoinProject.css";

export default function JoinProject() {
  const { code } = useParams();
  const navigate = useNavigate();
  const [invite, setInvite] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [joining, setJoining] = useState(false);

  const token = localStorage.getItem("token");

  useEffect(() => {
    fetch(`${BASE_URL}/invite/${code}`)
      .then((res) => {
        if (!res.ok) throw new Error("Invalid invite link");
        return res.json();
      })
      .then(setInvite)
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, [code]);

  async function handleJoin() {
    if (!token) {
      localStorage.setItem("pendingInvite", code);
      navigate("/login");
      return;
    }

    setJoining(true);
    try {
      const res = await fetch(`${BASE_URL}/invite/${code}/join`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` }
      });
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.detail || "Failed to join");
      }
      const data = await res.json();
      navigate(`/projects/${data.project_id}`);
    } catch (err) {
      setError(err.message);
    } finally {
      setJoining(false);
    }
  }

  if (loading) return <div className="join-page">Loading...</div>;
  if (error) return <div className="join-page"><p className="error">{error}</p></div>;

  return (
    <div className="join-page">
      <div className="join-card">
        <h1>Join Project</h1>
        <p>You've been invited as a <strong>{invite.role}</strong></p>
        <button className="btn-primary" onClick={handleJoin} disabled={joining}>
          {joining ? "Joining..." : token ? "Join Project" : "Login to Join"}
        </button>
      </div>
    </div>
  );
}