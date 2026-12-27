// Settings → What's New: what each release changed, newest first (views/whats-new.ts), as the desktop's About card lists it.
import { grouped, releases, releaseTitle } from '../../../views/whats-new';

export function WhatsNewPage() {
  return releases().map((r) => (
    <section key={r.version} className="ios-section">
      <h2 className="ios-section-header">{releaseTitle(r.version)}</h2>
      <div className="ios-group whats-new">
        {grouped(r.changes).map((g) => (
          <div key={g.heading}>
            <h3>{g.heading}</h3>
            <ul>
              {g.texts.map((t) => (
                <li key={t}>{t}</li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </section>
  ));
}
