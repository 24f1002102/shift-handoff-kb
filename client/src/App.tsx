// MODIFIED from the AppKit Lakebase starter (Quest 4) App.tsx: new layout and routes for
// the Shift Handoff KB (Dec 2026).
import { createBrowserRouter, RouterProvider, NavLink, Outlet } from 'react-router';
import { NotesPage } from './pages/NotesPage';
import { HandoffPage } from './pages/HandoffPage';
import { TodosPage } from './pages/TodosPage';

const linkClass = ({ isActive }: { isActive: boolean }) =>
  `rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
    isActive ? 'bg-[#0B2026] text-white' : 'text-[#0B2026]/70 hover:bg-[#EEEDE9] hover:text-[#0B2026]'
  }`;

function Layout() {
  return (
    <div className="flex h-screen flex-col bg-white text-[#0B2026]">
      <header className="flex items-center gap-4 border-b border-[#EEEDE9] px-5 py-2.5">
        <div className="flex items-center gap-2">
          <span className="grid h-7 w-7 place-items-center rounded-md bg-[#FF3621] text-xs font-bold text-white">SH</span>
          <div className="leading-tight">
            <p className="text-sm font-semibold">Shift Handoff KB</p>
            <p className="text-[10px] text-muted-foreground">Databricks Apps · Lakebase · pgvector RAG</p>
          </div>
        </div>
        <nav className="flex gap-1">
          <NavLink to="/" end className={linkClass}>
            Notes
          </NavLink>
          <NavLink to="/handoff" className={linkClass}>
            Handoff review
          </NavLink>
          <NavLink to="/todos" className={linkClass}>
            Todos
          </NavLink>
        </nav>
        <span className="ml-auto text-[11px] text-muted-foreground">Synthetic demo data</span>
      </header>
      <main className="min-h-0 flex-1">
        <Outlet />
      </main>
    </div>
  );
}

function TodosRoute() {
  return (
    <div className="h-full overflow-y-auto bg-[#F9F7F4] p-6">
      <TodosPage />
    </div>
  );
}

const router = createBrowserRouter([
  {
    element: <Layout />,
    children: [
      { path: '/', element: <NotesPage /> },
      { path: '/handoff', element: <HandoffPage /> },
      { path: '/todos', element: <TodosRoute /> },
    ],
  },
]);

export default function App() {
  return <RouterProvider router={router} />;
}
