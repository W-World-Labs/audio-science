import { Component, type ErrorInfo, type ReactNode } from 'react';
import { reportReactRenderError } from '../utils/radar-render-errors';

type Props = { children: ReactNode };
type State = { hasError: boolean };

export class RadarErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false };

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    void error;
    reportReactRenderError(info.componentStack);
  }

  render() {
    if (this.state.hasError) {
      return <main role="alert">页面遇到问题，请刷新后重试。</main>;
    }
    return this.props.children;
  }
}
