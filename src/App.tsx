import React, { useEffect } from 'react';
import { useProjectStore } from './store/useProjectStore';
import { HomeView } from './components/HomeView';
import { EditorView } from './components/EditorView';

export const App: React.FC = () => {
  const { initialized, currentProjectId, init } = useProjectStore();

  useEffect(() => {
    init();
  }, [init]);

  if (!initialized) {
    return (
      <div className="flex h-full items-center justify-center bg-slate-950 text-sm text-slate-400">
        PocketSketch DAW を起動中...
      </div>
    );
  }

  return currentProjectId ? <EditorView /> : <HomeView />;
};

export default App;
