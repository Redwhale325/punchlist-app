import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { BASE_URL } from "../api/client";
import "./CreateProject.css";

export default function CreateProject() {
  const navigate = useNavigate();
  const [form, setForm] = useState({
    project_name: "",
    description: "",
    location: "",
    start_date: "",
    expected_end_date: "",
    status: "Active",
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const role = localStorage.getItem("role");
    if (role !== "admin") {
      navigate("/projects");
    }
  }, [navigate]);

  function handleChange(e) {
    setForm({ ...form, [e.target.name]: e.target.value });
  }

  async function handleSubmit(e) {
    e.preventDefault();
    if (!form.project_name.trim()) {
      setError("Project name is required");
      return;
    }

    if (form.start_date && form.expected_end_date && form.expected_end_date < form.start_date ) {
      setError("Expected end date cannot be earlier than the start date.");
      return;
    }

    
    setError("");
    setLoading(true);

    const token = localStorage.getItem("token");

    try {
      const res = await fetch(`${BASE_URL}/projects`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(form),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.detail || "Failed to create project");
      }
      const data = await res.json();
      navigate(`/projects/${data.project_id}`);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="create-project-page">
      <header className="create-project-header">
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
        <button className="back-link" onClick={() => navigate("/projects")}>
          ← Back to Projects
        </button>
      </header>

      <main className="create-project-main">
        <h1>Create New Project</h1>
        <p className="subtitle">Enter project details to get started.</p>

        <form onSubmit={handleSubmit} className="create-form">
          <label>
            Project Name
            <input
              name="project_name"
              value={form.project_name}
              onChange={handleChange}
              placeholder="Enter project name"
              required
            />
          </label>

          <label>
            Description
            <textarea
              name="description"
              value={form.description}
              onChange={handleChange}
              placeholder="Optional description"
              rows={3}
            />
          </label>

          <label>
            Location
            <input
              name="location"
              value={form.location}
              onChange={handleChange}
              placeholder="e.g. Building A, Floor 2"
            />
          </label>

          <div className="date-row">
            <label>
              Start Date
              <input
                type="date"
                name="start_date"
                value={form.start_date}
                onChange={handleChange}
              />
            </label>
            <label>
              Expected End Date
              <input
                type="date"
                name="expected_end_date"
                value={form.expected_end_date}
                onChange={handleChange}
              />
            </label>
          </div>

          <label>
            Status
            <select name="status" value={form.status} onChange={handleChange}>
              <option value="Active">Active</option>
              <option value="Archived">Archived</option>
            </select>
          </label>

          <p className="hint">Dates are optional. New projects start as Active.</p>

          {error && <div className="form-error">{error}</div>}

          <div className="form-actions">
            <button type="button" className="btn-cancel" onClick={() => navigate("/projects")}>
              Cancel
            </button>
            <button type="submit" className="btn-create" disabled={loading}>
              {loading ? "Creating…" : "Create Project"}
            </button>
          </div>
        </form>
      </main>
    </div>
  );
}