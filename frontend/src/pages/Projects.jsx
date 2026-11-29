import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { BASE_URL } from "../api/client";
import "./Projects.css";

export default function Projects() {
  const navigate = useNavigate();
  const [projects, setProjects] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const role = localStorage.getItem("role");
  const userName = localStorage.getItem("userName");

  useEffect(() => {
    const token = localStorage.getItem("token");
    fetch(`${BASE_URL}/projects`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {}
    })
      .then((res) => res.json())
      .then((data) => setProjects(data))
      .catch(console.error)
      .finally(() => setLoading(false));
  }, []);

  const filtered = projects.filter((p) =>
    p.project_name.toLowerCase().includes(search.toLowerCase())
  );

  function handleLogout() {
    localStorage.removeItem("token");
    localStorage.removeItem("userName");
    localStorage.removeItem("role");
    navigate("/login");
  }

  return (
    <div className="projects-page">
      <header className="projects-header">
        <button className="brand" onClick={() => navigate("/projects")}>
          <span className="brand-icon">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <rect x="4" y="3" width="10" height="18" rx="1" />
              <path d="M14 9h6v12H4" />
              <path d="M8 7h2M8 11h2M8 15h2M17 13h1M17 17h1" />
            </svg>
          </span>
          <span>Punch List</span>
        </button>
        <div className="header-right">
          {role === "admin" && <span className="admin-badge">Admin</span>}
          <span className="user-name">{userName}</span>
          <button className="logout-btn" onClick={handleLogout}>Log out</button>
        </div>
      </header>

      <main className="projects-main">
        <div className="projects-heading">
          <h1>Projects</h1>
          <p>View and manage construction projects</p>
        </div>

        <div className="projects-toolbar">
          {role === "admin" && (
            <button className="btn-primary" onClick={() => navigate("/projects/new")}>
              + New Project
            </button>
          )}
          <input
            type="search"
            placeholder="Search projects..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="search-input"
          />
        </div>

        {loading ? (
          <p className="muted">Loading projects...</p>
        ) : filtered.length === 0 ? (
          <p className="muted">No projects found.</p>
        ) : (
          <div className="projects-list">
            {filtered.map((p) => (
              <button
                key={p.project_id}
                className="project-card"
                onClick={() => navigate(`/projects/${p.project_id}`)}
              >
                <div className="project-card-left">
                  <span className="folder-icon">📁</span>
                  <div>
                    <strong>{p.project_name}</strong>
                    <div className="muted">Project ID: {p.project_id}</div>
                  </div>
                </div>
                <span className="arrow">→</span>
              </button>
            ))}
          </div>
        )}
      </main>
    </div>
  );
}