import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import Home from "./pages/Home";
import SheetDetail from "./pages/SheetDetail";
import CreateProject from "./pages/CreateProject";
import Projects from "./pages/Projects";
import ProjectHome from "./pages/ProjectHome";
import Login from "./pages/Login";
import Register from "./pages/Register";

function RequireAuth({ children }) {
  const token = localStorage.getItem("token");
  if (!token) return <Navigate to="/login" replace />;
  return children;
}

function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Navigate to="/projects" replace />} />
        <Route path="/login" element={<Login />} />
        <Route path="/register" element={<Register />} />
        <Route path="/home" element={<RequireAuth><Home /></RequireAuth>} />
        <Route path="/sheets/:id" element={<RequireAuth><SheetDetail /></RequireAuth>} />
        <Route path="/projects/new" element={<RequireAuth><CreateProject /></RequireAuth>} />
        <Route path="/projects" element={<RequireAuth><Projects /></RequireAuth>} />
        <Route path="/projects/:projectId" element={<RequireAuth><ProjectHome /></RequireAuth>} />
      </Routes>
    </BrowserRouter>
  );
}

export default App;