import React from "react";
import { createRoot } from "react-dom/client";
import App from "./App.tsx";
import "./index.css";

// Aplica tema salvo antes do render para evitar flash
const savedTheme = localStorage.getItem('zc_theme');
if (savedTheme === 'dark') {
  document.documentElement.classList.add('dark');
  document.documentElement.style.colorScheme = 'dark';
} else {
  document.documentElement.classList.remove('dark');
  document.documentElement.style.colorScheme = 'light';
}

// Recarrega uma única vez quando um chunk JS não é encontrado após deploy
// (evita loop com flag em sessionStorage)
window.addEventListener('vite:preloadError', () => {
  if (!sessionStorage.getItem('zc_chunk_reload')) {
    sessionStorage.setItem('zc_chunk_reload', '1');
    window.location.reload();
  }
});

createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
