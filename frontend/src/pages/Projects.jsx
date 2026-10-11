
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import "./Projects.css";

export default function Projects() {
  const navigate = useNavigate();

  const [projects, setProjects] = useState([]);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    fetch("http://127.0.0.1:8000/projects")
      .then((response) => {
        if (!response.ok) {
          throw new Error("Failed to load projects");
        }
        return response.json();
      })
      .then((data) => {
        setProjects(data);
      })
      .catch((err) => {
        console.error("Failed to load projects:", err);
        setError("Unable to load projects.");
      })
      .finally(() => {
        setLoading(false);
      });
  }, []);

  const filteredProjects = projects.filter((project) =>
    project.project_name.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <div className="projects-page">
      {/* Header */}
      <header className="projects-header">
        <button
          type="button"
          className="projects-brand"
          onClick={() => navigate("/")}
          aria-label="Go to dashboard"
        >
          <span className="projects-logo">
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
          className="projects-header-link"
          onClick={() => navigate("/")}
        >
          ← Dashboard
        </button>
      </header>

      {/* Main content */}
      <main className="projects-main">
        <div className="projects-heading">
          <div>
            <h1>Projects</h1>
            <p>View and manage construction projects</p>
          </div>

          <button
            type="button"
            className="projects-new-button"
            onClick={() => navigate("/projects/new")}
          >
            + New Project
          </button>
        </div>

        {/* Project search */}
        <div className="projects-search-wrapper">
          <svg
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <circle cx="11" cy="11" r="8" />
            <path d="m21 21-4.35-4.35" />
          </svg>

          <input
            type="text"
            placeholder="Search projects..."
            aria-label="Search projects"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </div>

        {/* Project list */}
        <section className="projects-list">
          {loading ? (
            <p className="projects-message">Loading projects...</p>
          ) : error ? (
            <p className="projects-message" role="alert">
              {error}
            </p>
          ) : filteredProjects.length === 0 ? (
            <p className="projects-message">
              {search
                ? "No projects match your search."
                : "No projects yet. Create your first project!"}
            </p>
          ) : (
            filteredProjects.map((project) => (
              <button
                type="button"
                key={project.project_id}
                className="projects-card"
                onClick={() =>
                  navigate(`/projects/${project.project_id}`)
                }
              >
                <span className="projects-folder-icon">
                  <svg
                    width="24"
                    height="24"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M3 7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v10H3V7Z" />
                    <path d="M3 11h18" />
                  </svg>
                </span>

                <span className="projects-card-info">
                  <span className="projects-card-title">
                    {project.project_name}
                  </span>
                  <span className="projects-card-subtitle">
                    Project ID: {project.project_id}
                  </span>
                </span>

                <span className="projects-card-arrow" aria-hidden="true">
                  →
                </span>
              </button>
            ))
          )}
        </section>
      </main>
    </div>
  );
}
