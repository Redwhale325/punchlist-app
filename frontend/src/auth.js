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
  createTask: ["manager", "reviewer", "contractor"],
  placeMarker: ["manager", "reviewer", "contractor"],
  uploadPhoto: ["manager", "reviewer", "contractor", "subcontractor"],
  readyForReview: ["manager", "contractor", "subcontractor"],
  closeTask: ["manager", "reviewer"],
  assign: ["manager", "contractor"],
  deleteTask: ["manager"],
  deleteMarker: ["manager"],
  viewReport: ["manager", "reviewer", "contractor", "subcontractor"],
  comment: ["manager", "reviewer", "contractor", "subcontractor"],
};

  return (map[action] || []).includes(r);
}

export function getUserId() {
  const value = localStorage.getItem("userId");
  if (!value) return null;

  const id = Number(value);
  return Number.isInteger(id) && id > 0 ? id : null;
}

export function getAssignableUsers(projectRole, assignees = []) {
  const role = (projectRole || "").toLowerCase();

  if (role === "admin" || role === "manager") {
    return assignees;
  }

  if (role === "contractor") {
    const userId = getUserId();

    return assignees.filter(
      (user) =>
        user.role === "subcontractor" ||
        (
          user.role === "contractor" &&
          Number(user.user_id) === userId
        )
    );
  }

  return [];
}

export function canDeleteOwnedRecord(projectRole, creatorId) {
  const role = (projectRole || "").toLowerCase();

  if (role === "admin" || role === "manager") {
    return true;
  }

  const userId = getUserId();

  return (
    ["reviewer", "contractor"].includes(role) &&
    userId !== null &&
    creatorId != null &&
    Number(creatorId) === userId
  );
}

export function clearAuth() {
  localStorage.removeItem("token");
  localStorage.removeItem("userName");
  localStorage.removeItem("role");
  localStorage.removeItem("userId");
}