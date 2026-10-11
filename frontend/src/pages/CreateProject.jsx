
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import "./CreateProject.css";

export default function CreateProject() {
  const navigate = useNavigate();

  const [projectName, setProjectName] = useState("");
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(false);
  const [createdProjectId, setCreatedProjectId] = useState(null);

  const handleCreateProject = async (event) => {
    event.preventDefault();

    if (!projectName.trim()) {
      setMessage("Please enter a project name.");
      return;
    }

    setLoading(true);
    setMessage("");
    setCreatedProjectId(null);

    try {
      const response = await fetch("http://127.0.0.1:8000/projects", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          project_name: projectName.trim(),
        }),
      });

      if (!response.ok) {
        throw new Error("Failed to create project.");
      }

      const createdProject = await response.json();

      setMessage(
        `Project "${createdProject.project_name}" created successfully!`
      );
      setCreatedProjectId(createdProject.project_id);
      setProjectName("");
    } catch (error) {
      console.error(error);
      setMessage("Something went wrong. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="create-project-page">
      {/* Header */}
      <header className="create-project-header">
        <button
          type="button"
          className="create-project-brand"
          onClick={() => navigate("/")}
          aria-label="Go to dashboard"
        >
          <span className="create-project-logo">
            <svg
              width="22"
              height="22"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <rect x="4" y="3" width="10" height="18" rx="1" />
              <path d="M14 9h6v12H4" />
              <path d="M8 7h2M8 11h2M8 15h2M17 13h1M17 17h1" />
            </svg>
          </span>
          <span>Punch List</span>
        </button>

        <button
          type="button"
          className="create-project-back"
          onClick={() => navigate("/projects")}
        >
          ← Back to Projects
        </button>
      </header>

      {/* Main content */}
      <main className="create-project-main">
        <div className="create-project-heading">
          <h1>Create New Project</h1>
          <p>Enter a name to get started.</p>
        </div>

        <div className="create-project-card">
          <form onSubmit={handleCreateProject}>
            <label htmlFor="projectName">Project Name</label>

            <input
              id="projectName"
              type="text"
              value={projectName}
              onChange={(event) => {
                setProjectName(event.target.value);
                setMessage("");
                setCreatedProjectId(null);
              }}
              placeholder="Enter project name"
              disabled={loading}
            />

            <div className="create-project-actions">
              <button
                type="button"
                className="create-project-cancel"
                onClick={() => navigate("/projects")}
                disabled={loading}
              >
                Cancel
              </button>

              <button
                type="submit"
                className="create-project-submit"
                disabled={loading || !projectName.trim()}
              >
                {loading ? "Creating..." : "Create Project"}
              </button>
            </div>
          </form>

          {message && (
            <div
              className="create-project-message"
              role="status"
            >
              <p>{message}</p>

              {createdProjectId !== null && (
                <button
                  type="button"
                  className="create-project-open"
                  onClick={() =>
                    navigate(`/projects/${createdProjectId}`)
                  }
                >
                  Open Project →
                </button>
              )}
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
