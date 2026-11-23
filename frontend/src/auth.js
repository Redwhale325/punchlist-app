export function authHeaders(json = false) {
  const token = localStorage.getItem("token");
  const h = {};
  if (token) h.Authorization = `Bearer ${token}`;
  if (json) h["Content-Type"] = "application/json";
  return h;
}

export function can(role, action) {
  if (!role) return false;
  const map = {
    uploadSheet: ["admin", "manager"],
    placeMarker: ["admin", "manager", "contractor", "subcontractor"],
    createTask: ["admin", "manager", "contractor", "subcontractor"],
    assign: ["admin", "manager"],
    uploadPhoto: ["admin", "manager", "contractor", "subcontractor"],
    readyForReview: ["admin", "manager", "contractor", "subcontractor"],
    closeTask: ["admin", "manager", "reviewer"],
    deleteTask: ["admin", "manager"],
    invite: ["admin", "manager"],
  };
  return (map[action] || []).includes(role);
}