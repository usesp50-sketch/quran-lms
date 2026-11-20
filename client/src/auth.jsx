import { createContext, useContext, useState } from "react";
import { api, saveSession, clearSession, cachedUser } from "./api";

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(cachedUser);

  async function login(email, password) {
    const data = await api("/auth/login", { method: "POST", body: { email, password } });
    saveSession(data.token, data.user);
    setUser(data.user);
    return data.user;
  }

  function logout() {
    clearSession();
    setUser(null);
  }

  return (
    <AuthContext.Provider value={{ user, login, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);
