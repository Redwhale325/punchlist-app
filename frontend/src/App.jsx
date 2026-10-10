import { BrowserRouter, Routes, Route } from "react-router-dom";
import Home from "./pages/Home";
import SheetDetail from "./pages/SheetDetail";

function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/sheets/:id" element={<SheetDetail />} />
      </Routes>
    </BrowserRouter>
  );
}

export default App;