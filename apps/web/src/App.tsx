import { useState } from 'react';
import { Route, Routes, useLocation } from 'react-router-dom';
import { Link, NavLink, Navigate, useNavigate } from './links.tsx';
import { CataloguePage } from './pages/CataloguePage.tsx';
import { ContestListPage } from './pages/ContestListPage.tsx';
import { LovPage } from './pages/LovPage.tsx';
import { RulePage } from './pages/RulePage.tsx';
import { RulesPage } from './pages/RulesPage.tsx';
import { ContestWizard } from './wizard/ContestWizard.tsx';

/* PRUForce shell (D-021). Only Contest Setup works; the other nav items are placeholders. */

const Icon = ({ d }: { d: string }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
);
const ICONS = {
  home: 'M4 10.5 12 4l8 6.5V19a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1v-8.5ZM9 20v-6h6v6',
  goal: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4M9 15l2 2 4-4',
  agency: 'M3 5h18v11H3zM8 20h8M12 16v4M6 13l3-3 3 2 5-5',
  contest: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm3.5-12.5-2 5-5 2 2-5 5-2Z',
  search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14Zm5-2 4 4',
  bell: 'M6 16V11a6 6 0 1 1 12 0v5l1.5 2h-15L6 16Zm4 4h4',
};

export function App() {
  const [collapsed, setCollapsed] = useState(false);
  const [q, setQ] = useState('');
  const nav = useNavigate();
  const loc = useLocation();
  const inSetup = /^\/(contests|rules|catalogue|lovs)/.test(loc.pathname);
  return (
    <>
      <header className="shell-top">
        <span className="avatar" aria-label="Signed in user">A</span>
        <Link to="/contests" className="logo" aria-label="PRUForce home">PRU<i>Force</i></Link>
        <form className="top-search" role="search" onSubmit={e => { e.preventDefault(); nav(`/contests?${loc.search.includes('for=both') ? 'for=both&' : ''}q=${encodeURIComponent(q)}`); }}>
          <Icon d={ICONS.search} />
          <input type="search" placeholder="Enter keywords to search" aria-label="Search contests" value={q} onChange={e => setQ(e.target.value)} />
        </form>
        <span className="bell" aria-label="Notifications"><Icon d={ICONS.bell} /></span>
      </header>
      <div className="shell-body">
        <nav className={`side-nav${collapsed ? ' collapsed' : ''}`} aria-label="Main">
          <button className="nav-toggle" onClick={() => setCollapsed(c => !c)} aria-label={collapsed ? 'Expand menu' : 'Collapse menu'}>{collapsed ? '›' : '‹'}</button>
          <span className="nav-item disabled" title="Not part of this app yet"><Icon d={ICONS.home} /><span>Home</span></span>
          <span className="nav-item disabled" title="Not part of this app yet"><Icon d={ICONS.goal} /><span>Goal Setting</span></span>
          <span className="nav-item disabled" title="Not part of this app yet"><Icon d={ICONS.agency} /><span>Agency Overview</span></span>
          <NavLink to="/contests" className={`nav-item${inSetup ? ' active' : ''}`}><Icon d={ICONS.contest} /><span>Contest Setup</span></NavLink>
        </nav>
        <main className="content">
          <Routes>
            <Route path="/" element={<Navigate to="/contests" replace />} />
            <Route path="/contests/:business" element={<ContestListPage />} />
            <Route path="/contests/:business/new" element={<ContestWizard />} />
            <Route path="/contests/:business/:id" element={<ContestWizard />} />
            <Route path="/rules/:business" element={<RulesPage />} />
            <Route path="/rules/:business/new" element={<RulePage />} />
            <Route path="/rules/:business/:id" element={<RulePage />} />
            <Route path="/catalogue/:business" element={<CataloguePage />} />
            <Route path="/lovs/:business" element={<LovPage />} />
            <Route path="*" element={<p>Page not found. <Link to="/contests">Go to Contest Setup</Link></p>} />
          </Routes>
        </main>
      </div>
    </>
  );
}
