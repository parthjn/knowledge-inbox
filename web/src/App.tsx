import { AskPanel } from "./components/AskPanel";
import { IngestForm } from "./components/IngestForm";
import { ItemList } from "./components/ItemList";
import { useItems } from "./hooks/useItems";

export function App() {
  const { items, total, loading, error, addItem, removeItem, readyCount } = useItems();

  return (
    <div className="app">
      <header className="app-header">
        <h1>Knowledge Inbox</h1>
        <p className="muted">Save notes and links, then ask questions about them.</p>
      </header>
      <main className="layout">
        <section className="column">
          <IngestForm onSubmit={addItem} />
          <ItemList items={items} total={total} loading={loading} error={error} onDelete={removeItem} />
        </section>
        <section className="column">
          <AskPanel readyCount={readyCount} />
        </section>
      </main>
    </div>
  );
}
