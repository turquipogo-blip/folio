import { useState } from "react";
import { AuthGate } from "./components/AuthGate";
import { FolioApp } from "./components/FolioApp";
import { isLoggedIn } from "./lib/auth/store";
import "./App.css";

export default function App() {
  // On ajoute un état pour savoir si on est en mode démo
  const [isDemo, setIsDemo] = useState(false);
  const [ready, setReady] = useState(() => isLoggedIn());

  // Si on est en mode démo, on affiche l'app avec la prop isDemo
  if (isDemo) {
    return <FolioApp onLogout={() => setIsDemo(false)} isDemo={true} />;
  }

  // Si on n'est pas connecté (et pas en démo), on affiche l'écran de connexion
  if (!ready) {
    return (
      <AuthGate 
        onReady={() => setReady(true)} 
        onDemo={() => setIsDemo(true)} // On passe la fonction pour lancer la démo
      />
    );
  }

  // Sinon, on affiche l'application normale
  return <FolioApp onLogout={() => setReady(false)} />;
}