import { NavLink, Navigate, Route, Routes } from 'react-router-dom';
import { CataloguePage } from './pages/CataloguePage.tsx';
import { ContestPage } from './pages/ContestPage.tsx';
import { ContestsPage } from './pages/ContestsPage.tsx';
import { RulePage } from './pages/RulePage.tsx';
import { RulesPage } from './pages/RulesPage.tsx';

export function App() {
  return (
    <>
      <header className="app-header">
        <div className="app-header-in">
          <NavLink to="/" className="brand"><span className="brand-mark" aria-hidden="true" />Contest Configurator</NavLink>
          <nav className="nav" aria-label="Main">
            <NavLink to="/contests">Contests</NavLink>
            <NavLink to="/rules">Rule library</NavLink>
            <NavLink to="/catalogue">Catalogue</NavLink>
          </nav>
        </div>
      </header>
      <main className="main">
        <Routes>
          <Route path="/" element={<Navigate to="/contests" replace />} />
          <Route path="/contests" element={<ContestsPage />} />
          <Route path="/contests/new" element={<ContestPage />} />
          <Route path="/contests/:id" element={<ContestPage />} />
          <Route path="/rules" element={<RulesPage />} />
          <Route path="/rules/new" element={<RulePage />} />
          <Route path="/rules/:id" element={<RulePage />} />
          <Route path="/catalogue" element={<CataloguePage />} />
          <Route path="*" element={<p>Page not found. <NavLink to="/contests">Go to contests</NavLink></p>} />
        </Routes>
      </main>
    </>
  );
}
