export function getToken() {
  return localStorage.getItem("token");
}

export function getUserName() {
  return localStorage.getItem("userName") || "";
}

export function getGlobalRole() {
  return (localStorage.getItem("role") || "").toLowerCase();
}

export function authHeaders(json = false) {
  const token = getToken();
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (json) headers["Content-Type"] = "application/json";
  return headers;
}

export function can(projectRole, action) {
  const r = (projectRole || "").toLowerCase();
  if (!r) return false;
  if (r === "admin") return true;

  const map = {
    invite: ["manager"],
    removeMember: ["manager"],
    uploadSheet: ["manager"],
    assignSheet: ["manager"],
    createTask: ["manager", "contractor", "subcontractor"],
    placeMarker: ["manager", "contractor", "subcontractor"],
    uploadPhoto: ["manager", "contractor", "subcontractor"],
    readyForReview: ["manager", "contractor", "subcontractor"],
    closeTask: ["manager", "reviewer"],
    assign: ["manager"],
    deleteTask: ["manager"],
    deleteMarker: ["manager"],
    viewReport: ["manager", "reviewer", "contractor", "subcontractor"],
    comment: ["manager", "reviewer", "contractor", "subcontractor"],
  };

  return (map[action] || []).includes(r);
}

export function clearAuth() {
  localStorage.removeItem("token");
  localStorage.removeItem("userName");
  localStorage.removeItem("role");
}