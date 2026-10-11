import { useState, useEffect, useRef } from "react";
import { useParams, useNavigate, useLocation } from "react-router-dom";
import { Document, Page, pdfjs } from "react-pdf";
import "react-pdf/dist/Page/AnnotationLayer.css";
import "react-pdf/dist/Page/TextLayer.css";
import "./SheetDetail.css";

// Configure pdf.js worker
pdfjs.GlobalWorkerOptions.workerSrc = new URL(
  "pdfjs-dist/build/pdf.worker.min.mjs",
  import.meta.url
).toString();

export default function SheetDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const fromProjectId = location.state?.fromProjectId;

  const [sheet, setSheet] = useState(null);
  const [numPages, setNumPages] = useState(null);
  const [pageNumber, setPageNumber] = useState(1);
  const [menuOpen, setMenuOpen] = useState(false);
  const [loading, setLoading] = useState(true);

  const [markers, setMarkers] = useState([]);
  const [placingMarker, setPlacingMarker] = useState(false);
  const pageWrapperRef = useRef(null);

  useEffect(() => {
    fetch(`http://127.0.0.1:8000/sheets/${id}`)
      .then((res) => res.json())
      .then((data) => {
        setSheet(data);
        setLoading(false);
      })
      .catch(() => setLoading(false));
  }, [id]);

  useEffect(() => {
    fetchMarkers();
  }, [id]);

  const fetchMarkers = () => {
    fetch(`http://127.0.0.1:8000/sheets/${id}/markers`)
      .then((res) => res.json())
      .then((data) => setMarkers(data))
      .catch((err) => console.error("Failed to load markers:", err));
  };

  function onDocumentLoadSuccess({ numPages }) {
    setNumPages(numPages);
  }

  const handlePageClick = async (e) => {
    if (!placingMarker || !pageWrapperRef.current) return;

    const rect = pageWrapperRef.current.getBoundingClientRect();
    const xNorm = (e.clientX - rect.left) / rect.width;
    const yNorm = (e.clientY - rect.top) / rect.height;

    const label = window.prompt("Add a note for this marker (optional):") || "";

    try {
      const res = await fetch(`http://127.0.0.1:8000/sheets/${id}/markers`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          page_number: pageNumber,
          x_norm: xNorm,
          y_norm: yNorm,
          label,
        }),
      });

      if (res.ok) {
        const created = await res.json();
        setMarkers((prev) => [...prev, created]);
        setPlacingMarker(false);
      } else {
        const errText = await res.text();
        console.error("Create marker failed:", res.status, errText);
        alert("Failed to create marker. Check console for details.");
      }
    } catch (err) {
      console.error("Create marker threw an exception:", err);
      alert(`Something went wrong placing the marker: ${err.message}`);
    }
  };

  const handleDeleteMarker = async (markerId) => {
    if (!window.confirm("Delete this marker?")) return;

    try {
      const res = await fetch(`http://127.0.0.1:8000/markers/${markerId}`, {
        method: "DELETE",
      });
      if (res.ok) {
        setMarkers((prev) => prev.filter((m) => m.id !== markerId));
      } else {
        alert("Failed to delete marker.");
      }
    } catch (err) {
      console.error("Delete marker threw an exception:", err);
    }
  };

  if (loading) return <div className="loading">Loading sheet...</div>;
  if (!sheet) return <div className="loading">Sheet not found</div>;

  const markersOnThisPage = markers.filter((m) => m.page_number === pageNumber);

  return (
    <div className="sheet-detail">
      {/* Top bar */}
      <header className="sheet-header">
        <button className="back-btn" onClick={() => navigate(fromProjectId ? `/projects/${fromProjectId}` : "/")}>
          ← Back
        </button>

        <h1>{sheet.name}</h1>

        <div className="header-actions">
          <button
            className={placingMarker ? "btn-primary" : "btn-secondary"}
            onClick={() => setPlacingMarker((p) => !p)}
          >
            {placingMarker ? "Click on the drawing to place..." : "+ Add Marker"}
          </button>
          <button className="btn-secondary" onClick={() => setMenuOpen(!menuOpen)}>
            ⋮ Menu
          </button>

          {menuOpen && (
            <div className="popup-menu">
              <button onClick={() => alert("Insert new page – coming soon")}>
                + New Page
              </button>
              <button onClick={() => alert("Replace / Insert PDF – coming soon")}>
                Insert PDF
              </button>
              <button onClick={() => alert("Export report – coming soon")}>
                Export Report
              </button>
              <button onClick={() => setMenuOpen(false)}>Close</button>
            </div>
          )}
        </div>
      </header>

      {/* PDF Viewer */}
      <div className="pdf-container">
        {sheet.pdf_path ? (
          <>
            <div
              className="pdf-page-wrapper"
              ref={pageWrapperRef}
              onClick={handlePageClick}
              style={{
                position: "relative",
                display: "inline-block",
                cursor: placingMarker ? "crosshair" : "default",
              }}
            >
              <Document
                file={`http://127.0.0.1:8000${sheet.pdf_path}`}
                onLoadSuccess={onDocumentLoadSuccess}
                loading={<p>Loading PDF...</p>}
              >
                <Page pageNumber={pageNumber} width={900} />
              </Document>

              {markersOnThisPage.map((m) => (
                <div
                  key={m.id}
                  title={m.label || "Marker"}
                  onClick={(e) => {
                    e.stopPropagation();
                    handleDeleteMarker(m.id);
                  }}
                  style={{
                    position: "absolute",
                    left: `${m.x_norm * 100}%`,
                    top: `${m.y_norm * 100}%`,
                    transform: "translate(-50%, -100%)",
                    width: "24px",
                    height: "24px",
                    borderRadius: "50% 50% 50% 0",
                    background: "#e8590c",
                    border: "2px solid white",
                    boxShadow: "0 1px 4px rgba(0,0,0,0.4)",
                    cursor: "pointer",
                  }}
                />
              ))}
            </div>

            {numPages && (
              <div className="page-controls">
                <button
                  disabled={pageNumber <= 1}
                  onClick={() => setPageNumber((p) => p - 1)}
                >
                  Previous
                </button>
                <span>
                  Page {pageNumber} of {numPages}
                </span>
                <button
                  disabled={pageNumber >= numPages}
                  onClick={() => setPageNumber((p) => p + 1)}
                >
                  Next
                </button>
              </div>
            )}
          </>
        ) : (
          <div className="no-pdf">
            <p>No PDF attached to this sheet yet.</p>
            <p>Use the Menu → Insert PDF to add one.</p>
          </div>
        )}
      </div>
    </div>
  );
}