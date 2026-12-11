import { useState } from "react";
import { AuthGate } from "./components/AuthGate";
import { FolioApp } from "./components/FolioApp";
import { isLoggedIn } from "./lib/auth/store";
import "./App.css";

export default function App() {
  const [ready, setReady] = useState(() => isLoggedIn());

  if (!ready) {
    return <AuthGate onReady={() => setReady(true)} />;
  }

  return <FolioApp onLogout={() => setReady(false)} />;
}
