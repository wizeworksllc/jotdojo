/**
 * Runs before the app hydrates, the one place that lands ahead of react-dom.
 * WizeLens hooks every React commit; the provider sends only when this page is traced.
 */
import "@wizeworks/lens-react/install";
