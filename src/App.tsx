import { useState } from 'react';
import type { CoaDoc } from './coa/model';
import CreatePage, { type Initial } from './pages/CreatePage';
import HistoryPage from './pages/HistoryPage';
import ImportPage from './pages/ImportPage';
import logo from './assets/img/dc00efb4b8.jpg';

type Page = 'create' | 'history' | 'import';

export default function App() {
  const [page, setPage] = useState<Page>('create');
  const [initial, setInitial] = useState<Initial | null>(null);
  const open = (id: string, doc: CoaDoc) => { setInitial({ id, doc, nonce: Date.now() }); setPage('create'); };
  const nav: [Page, string][] = [['create', 'Create COA'], ['history', 'Saved COAs'], ['import', 'Import Excel']];
  return (
    <div className="app">
      <header className="topbar no-print">
        <div className="brand"><img src={logo} alt="" /><div><b>COA System</b><span>PT Lami Packaging Indonesia</span></div></div>
        <nav>{nav.map(([k, l]) => <button key={k} className={page === k ? 'on' : ''} onClick={() => setPage(k)}>{l}</button>)}</nav>
      </header>
      <main className="main">
        {/* keep the editor mounted so an unsaved sheet survives a tab switch */}
        <div hidden={page !== 'create'}><CreatePage initial={initial} /></div>
        {page === 'history' && <HistoryPage onOpen={open} />}
        {page === 'import' && <ImportPage />}
      </main>
    </div>
  );
}
