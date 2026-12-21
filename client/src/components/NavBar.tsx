import { NavLink, useNavigate } from "react-router-dom";
import { useAuth } from "../hooks/useAuth";
import { useToast } from "../hooks/useToast";
import { Avatar } from "./Avatar";
import { BrandMark } from "./BrandMark";
import { LiveIndicator } from "./LiveIndicator";

const linkClass = ({ isActive }: { isActive: boolean }) => (isActive ? "active" : "");

export function NavBar() {
  const { user, logout } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();

  async function handleLogout() {
    await logout();
    toast.success("You've been logged out");
    navigate("/login");
  }

  return (
    <nav className="navbar" aria-label="Main">
      <BrandMark />
      <ul className="navbar-links">
        {user && (
          <>
            <li>
              <NavLink to="/" end className={linkClass}>
                Dashboard
              </NavLink>
            </li>
            <li>
              <NavLink to="/groups" className={linkClass}>
                Groups
              </NavLink>
            </li>
          </>
        )}
        <li>
          <NavLink to="/algorithm" className={linkClass}>
            Algorithm demo
          </NavLink>
        </li>
      </ul>
      <div className="navbar-spacer" />
      {user ? (
        <div className="navbar-user">
          <LiveIndicator />
          <Avatar name={user.name} seed={user.id} size="sm" />
          <span className="user-name">{user.name}</span>
          <button type="button" className="btn-sm" onClick={handleLogout}>
            Log out
          </button>
        </div>
      ) : (
        <div className="navbar-user">
          <NavLink to="/login" className="btn btn-sm">
            Log in
          </NavLink>
          <NavLink to="/register" className="btn btn-primary btn-sm">
            Sign up
          </NavLink>
        </div>
      )}
    </nav>
  );
}
