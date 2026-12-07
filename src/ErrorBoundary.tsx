import { Component, type ReactNode } from 'react';

type Props = { children: ReactNode };
type State = { error: Error | null };

/**
 * Last-resort guard: without an error boundary, any render-phase exception
 * unmounts the whole app and leaves a blank screen. Show a recoverable
 * message instead; autosaved work can be restored after reloading.
 */
export default class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error) {
    console.error('Manga Page Editor crashed:', error);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="error-fallback" role="alert">
        <h1>エラーが発生しました</h1>
        <p>予期しないエラーで画面を表示できません。自動保存データが残っている場合は、再読み込み後に復元できます。</p>
        <pre>{this.state.error.message}</pre>
        <button onClick={() => window.location.reload()}>再読み込み</button>
      </div>
    );
  }
}
