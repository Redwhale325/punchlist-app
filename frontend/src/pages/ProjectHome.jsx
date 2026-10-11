
import { useEffect, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import "./ProjectHome.css";

export default function ProjectHome() {
  const { projectId } = useParams();
  const navigate = useNavigate();

  const [project, setProject] = useState(null);
  const [sheets, setSheets] = useState([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [sheetsLoading, setSheetsLoading] = useState(true);
  const [sheetsError, setSheetsError] = useState("");

  // Controls which section is shown in the project workspace
  const [activeSection, setActiveSection] = useState("overview");

  // Get the selected project's information
  useEffect(() => {
    setLoading(true);
    setError("");
    setProject(null);

    fetch(`http://127.0.0.1:8000/projects/${projectId}`)
      .then((response) => {
        if (!response.ok) {
          throw new Error("Project not found");
        }
        return response.json();
      })
      .then((data) => {
        setProject(data);
      })
      .catch((err) => {
        console.error(err);
        setError("Unable to load project.");
      })
      .finally(() => {
        setLoading(false);
      });
  }, [projectId]);

  // Get drawing sheets belonging to the selected project
  useEffect(() => {
    setSheets([]);
    setSheetsLoading(true);
    setSheetsError("");

    fetch(`http://127.0.0.1:8000/projects/${projectId}/sheets`)
      .then((response) => {
        if (!response.ok) {
          throw new Error("Failed to load drawing sheets");
        }
        return response.json();
      })
      .then((data) => {
        setSheets(data);
      })
      .catch((err) => {
        console.error(err);
        setSheetsError("Unable to load drawing sheets.");
      })
      .finally(() => {
        setSheetsLoading(false);
      });
  }, [projectId]);

  // Keep the correct return path when opening a drawing
  const openSheet = (sheetId) => {
    navigate(`/sheets/${sheetId}`, {
      state: { fromProjectId: projectId },
    });
  };

  if (loading) {
    return (
      <div className="project-home-page">
        <p className="project-home-loading">Loading project...</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="project-home-page">
        <div className="project-home-loading">
          <button
            type="button"
            onClick={() => navigate("/projects")}
          >
            ← Back to Projects
          </button>
          <p role="alert">{error}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="project-home-page">
      {/* Header */}
      <header className="project-home-header">
        <button
          type="button"
          className="project-home-brand"
          onClick={() => navigate("/")}
          aria-label="Go to dashboard"
        >
          <span className="project-home-logo">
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
          className="project-home-back"
          onClick={() => navigate("/projects")}
        >
          ← Back to Projects
        </button>
      </header>

      {/* Project workspace */}
      <div className="project-home-layout">
        {/* Sidebar */}
        <aside className="project-home-sidebar">
          <div className="project-home-sidebar-title">
            <h2>{project.project_name}</h2>
            <p>Project ID: {project.project_id}</p>
          </div>

          <nav className="project-home-nav" aria-label="Project navigation">
            <button
              type="button"
              className={`project-home-nav-item ${
                activeSection === "overview" ? "active" : ""
              }`}
              onClick={() => setActiveSection("overview")}
            >
              <span aria-hidden="true">▦</span>
              Overview
            </button>

            <button
              type="button"
              className={`project-home-nav-item ${
                activeSection === "drawings" ? "active" : ""
              }`}
              onClick={() => setActiveSection("drawings")}
            >
              <span aria-hidden="true">▤</span>
              Drawings
            </button>

            <div className="project-home-nav-item disabled">
              <span aria-hidden="true">☷</span>
              Punch List
              <span className="project-home-coming-soon">Later</span>
            </div>

            <div className="project-home-nav-item disabled">
              <span aria-hidden="true">▧</span>
              Reports
              <span className="project-home-coming-soon">Later</span>
            </div>
          </nav>
        </aside>

        {/* Main content */}
        <main className="project-home-main">
          {activeSection === "overview" ? (
            <>
              <div className="project-home-heading">
                <h1>Project Overview</h1>
                <p>{project.project_name}</p>
              </div>

              <div className="project-home-summary">
                <div className="project-home-stat-card">
                  <p>Drawing Sheets</p>
                  <h2>{sheetsLoading || sheetsError ? "—" : sheets.length}</h2>
                </div>
              </div>

              <section className="project-home-content-card">
                <div className="project-home-section-heading">
                  <h2>Drawing Sheets</h2>
                  <button
                    type="button"
                    className="project-home-link"
                    onClick={() => setActiveSection("drawings")}
                  >
                    View All →
                  </button>
                </div>

                {sheetsLoading ? (
                  <p>Loading drawing sheets...</p>
                ) : sheetsError ? (
                  <p role="alert">{sheetsError}</p>
                ) : sheets.length === 0 ? (
                  <p>No drawing sheets found for this project.</p>
                ) : (
                  <div className="project-home-sheet-list">
                    {sheets.slice(0, 3).map((sheet) => (
                      <button
                        type="button"
                        key={sheet.id}
                        className="project-home-sheet"
                        onClick={() => openSheet(sheet.id)}
                      >
                        <span>
                          <strong>{sheet.name}</strong>
                          <small>Status: {sheet.status}</small>
                        </span>
                        <span aria-hidden="true">→</span>
                      </button>
                    ))}
                  </div>
                )}
              </section>
            </>
          ) : (
            <>
              <div className="project-home-heading">
                <h1>Drawing Sheets</h1>
                <p>Drawings for {project.project_name}</p>
              </div>

              <section className="project-home-content-card">
                {sheetsLoading ? (
                  <p>Loading drawing sheets...</p>
                ) : sheetsError ? (
                  <p role="alert">{sheetsError}</p>
                ) : sheets.length === 0 ? (
                  <p>No drawing sheets found for this project.</p>
                ) : (
                  <div className="project-home-sheet-list">
                    {sheets.map((sheet) => (
                      <button
                        type="button"
                        key={sheet.id}
                        className="project-home-sheet"
                        onClick={() => openSheet(sheet.id)}
                      >
                        <span>
                          <strong>{sheet.name}</strong>
                          <small>Status: {sheet.status}</small>
                        </span>
                        <span aria-hidden="true">→</span>
                      </button>
                    ))}
                  </div>
                )}
              </section>
            </>
          )}
        </main>
      </div>
    </div>
  );
}
