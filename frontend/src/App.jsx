import { BrowserRouter, Routes, Route } from "react-router-dom";
import Home from "./pages/Home";
import SheetDetail from "./pages/SheetDetail";
import CreateProject from "./pages/CreateProject";
import Projects from "./pages/Projects";
import ProjectHome from "./pages/ProjectHome";

function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/sheets/:id" element={<SheetDetail />} />
        <Route path="/projects/new" element={<CreateProject />} />
        <Route path="/projects" element={<Projects />} />
        <Route path="/projects/:projectId" element={<ProjectHome />} />
      </Routes>
    </BrowserRouter>
  );
}

export default App;