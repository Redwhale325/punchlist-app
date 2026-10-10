import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import "./Home.css";

export default function Home() {
  const navigate = useNavigate();

  const [sheets, setSheets] = useState([]);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [newSheetName, setNewSheetName] = useState("");
  const [newSheetFile, setNewSheetFile] = useState(null);
  const [showModal, setShowModal] = useState(false);

  // Fetch sheets from backend
  useEffect(() => {
    fetch("http://127.0.0.1:8000/sheets")
      .then((res) => res.json())
      .then((data) => {
        setSheets(data);
        setLoading(false);
      })
      .catch((err) => {
        console.error("Failed to load sheets:", err);
        setLoading(false);
      });
  }, []);

  const filteredSheets = sheets.filter((sheet) =>
    sheet.name.toLowerCase().includes(search.toLowerCase())
  );

  const handleCreateSheet = async () => {
    if (!newSheetName.trim()) return;

    try {
      const formData = new FormData();
      formData.append("name", newSheetName);
      if (newSheetFile) {
        formData.append("file", newSheetFile);
      }

      const res = await fetch("http://127.0.0.1:8000/sheets", {
        method: "POST",
        body: formData, // no Content-Type header needed
      });

      if (res.ok) {
        const created = await res.json();
        setSheets([created, ...sheets]);
        setNewSheetName("");
        setNewSheetFile(null);
        setShowModal(false);
      } else {
        const errText = await res.text();
        console.error("Create failed:", res.status, errText);
        alert(`Failed to create sheet (status ${res.status}). Check console for details.`);
      }
    } catch (err) {
      console.error("Create sheet threw an exception:", err);
      alert(`Something went wrong creating the sheet: ${err.message}`);
    }
  };

  return (
    <div className="home">
      {/* Header */}
      <header className="header">
        <div className="header-left">
          <div className="logo">P</div>
          <h1>Punch List</h1>
        </div>

        <div className="header-right">
          <input
            type="text"
            placeholder="Search sheets..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="search-input"
          />
          <button className="btn-primary" onClick={() => setShowModal(true)}>
            + New Sheet
          </button>
        </div>
      </header>

      <main className="main">
        {/* Stats */}
        <div className="stats">
          <div className="stat-card">
            <p className="stat-label">Sheets</p>
            <p className="stat-value">{sheets.length}</p>
          </div>
          <div className="stat-card">
            <p className="stat-label">Open Items</p>
            <p className="stat-value">
              {sheets.reduce((sum, s) => sum + (s.open_items || 0), 0)}
            </p>
          </div>
          <div className="stat-card">
            <p className="stat-label">High Priority</p>
            <p className="stat-value danger">
              {sheets.reduce((sum, s) => sum + (s.high_priority || 0), 0)}
            </p>
          </div>
        </div>

        {/* Sheets List */}
        <section>
          <h2 className="section-title">My Sheets</h2>

          {loading ? (
            <p className="empty">Loading sheets...</p>
          ) : filteredSheets.length === 0 ? (
            <p className="empty">No sheets yet. Create your first one!</p>
          ) : (
            <div className="sheets-list">
              {filteredSheets.map((sheet) => (
                <div
                  key={sheet.id}
                  className="sheet-card"
                  onClick={() => navigate(`/sheets/${sheet.id}`)}
                >
                  <div className="sheet-info">
                    <div className="sheet-title-row">
                      <h3>{sheet.name}</h3>
                      <span
                        className={`badge ${
                          sheet.status === "Active"
                            ? "badge-active"
                            : "badge-closed"
                        }`}
                      >
                        {sheet.status}
                      </span>
                    </div>
                    <p className="sheet-meta">
                      {sheet.open_items} open · {sheet.high_priority} high
                      priority
                    </p>
                  </div>
                  <div className="sheet-arrow">→</div>
                </div>
              ))}
            </div>
          )}
        </section>
      </main>

      {/* New Sheet Modal */}
      {showModal && (
        <div className="modal-overlay" onClick={() => setShowModal(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3>Create New Sheet</h3>
            <input
              type="text"
              placeholder="Sheet name..."
              value={newSheetName}
              onChange={(e) => setNewSheetName(e.target.value)}
              className="search-input"
              style={{ width: "100%", marginBottom: "16px" }}
              autoFocus
            />
            <input
              type="file"
              accept="application/pdf"
              onChange={(e) => setNewSheetFile(e.target.files[0])}
              style={{ width: "100%", marginBottom: "16px" }}
            />
            <div
              style={{
                display: "flex",
                gap: "10px",
                justifyContent: "flex-end",
              }}
            >
              <button
                className="btn-secondary"
                onClick={() => setShowModal(false)}
              >
                Cancel
              </button>
              <button className="btn-primary" onClick={handleCreateSheet}>
                Create
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}