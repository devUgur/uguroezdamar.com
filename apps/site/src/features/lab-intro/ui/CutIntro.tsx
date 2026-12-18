import { BlueprintLens } from "./BlueprintLens";

const LAYERS = ["Interface", "Components", "API & Data", "Delivery"] as const;

/**
 * The name, cut open. A hairline runs through it once, the two halves part, and between them the
 * layers of a product show: the site's one idea in its first second. Scrolling opens the cut further
 * into the cross-section below. Readers get the plain heading; the halves are decoration.
 */
export function CutIntro() {
  return (
    <BlueprintLens cue="Scroll to cut it open ↓" className="xs-intro relative flex min-h-[100svh] flex-col justify-center overflow-x-clip">
      <div className="xs-grid" data-lens-layer aria-hidden="true"><div className="site-container xs-grid__columns" /></div>
      <div className="site-container">
        <p className="xs-fade xs-fade--1 mb-6 font-mono text-xs uppercase tracking-[0.16em] text-muted-foreground sm:text-sm">
          Full-Stack Engineer <span className="mx-2 text-border">/</span> Dortmund
        </p>

        <h1 className="sr-only">Ugur Özdamar, Full-Stack Engineer</h1>
        <div className="xs-name text-[clamp(3.25rem,12.5vw,12.5rem)] leading-[0.95] tracking-[-0.045em]" aria-hidden="true">
          <div className="xs-name__half xs-name__half--top font-serif">
            <span className="xs-name__text">Ugur Özdamar</span>
          </div>
          <div className="xs-name__half xs-name__half--bottom font-serif">
            <span className="xs-name__text">Ugur Özdamar</span>
          </div>
          <div className="xs-name__drawing font-serif" data-lens-layer>
            <span className="xs-name__text">Ugur Özdamar</span>
            <i className="xs-guide xs-guide--cap"><b>cap height</b></i>
            <i className="xs-guide xs-guide--x"><b>x-height</b></i>
            <i className="xs-guide xs-guide--base"><b>baseline · Playfair Display 400</b></i>
          </div>
          <div className="xs-name__seam">
            <span className="xs-name__cut" />
            <ol className="xs-name__layers font-mono">
              {LAYERS.map((layer, index) => (
                <li key={layer}>
                  <span className="hidden text-muted-foreground sm:inline">{String(index + 1).padStart(2, "0")} </span>{layer}
                </li>
              ))}
            </ol>
          </div>
        </div>

        <p className="xs-fade xs-fade--2 mt-10 max-w-xl font-serif text-[clamp(1.5rem,3vw,2.25rem)] leading-tight tracking-tight">
          I build the whole thing — from the pixel to the server.
        </p>
      </div>

    </BlueprintLens>
  );
}
