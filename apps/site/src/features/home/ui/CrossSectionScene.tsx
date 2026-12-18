import Image from "next/image";

export type Layer = "interface" | "components" | "api" | "data" | "delivery";

type Props = {
  cover: string;
  /** "01 Interface" … "04 Delivery", in the page's language. */
  tags: readonly string[];
  api: string[];
  data: string[];
  delivery: string[];
  live?: string;
};

/** The steps every change goes through on its way out; the layer shows the process, not numbers. */
const PIPELINE = ["commit", "test", "build", "deploy", "run"] as const;
const CELLS = Array.from({ length: 35 }, (_, cell) => cell);
const CORNERS = ["nw", "ne", "sw", "se"] as const;

function Nodes({ label, names }: { label: string; names: string[] }) {
  if (names.length === 0) return null;
  return (
    <div className="xs-flow__row">
      <span className="xs-flow__label">{label}</span>
      {names.map((name) => <span key={name} className="xs-node">{name}</span>)}
    </div>
  );
}

/**
 * The exploded assembly drawing of one product. Four plates (interface, components, API and data,
 * delivery) sit on assembly axes; two axes carry a request down and its answer back up. A gauge
 * beside the stack reads how far it is pulled apart. Decoration only: the captions carry the meaning.
 */
export function CrossSectionScene({ cover, tags, api, data, delivery, live }: Props) {
  return (
    <div className="xs-scene" aria-hidden="true">
      <div className="xs-layers">
        {CORNERS.map((corner) => <i key={corner} className={`xs-pin xs-pin--${corner}`} />)}
        <i className="xs-pin xs-pin--request"><b className="xs-packet" /></i>
        <i className="xs-pin xs-pin--response"><b className="xs-packet" /></i>

        <div className="xs-layer xs-layer--4">
          <span className="xs-layer__tag">{tags[3]}</span>
          <div className="xs-delivery">
            <ol className="xs-pipeline">
              {PIPELINE.map((step) => <li key={step} className="xs-step">{step}</li>)}
            </ol>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              {delivery.map((name) => <span key={name}>{name}</span>)}
              {live ? <span className="xs-live">{live} · live</span> : null}
            </div>
          </div>
        </div>

        <div className="xs-layer xs-layer--3">
          <span className="xs-layer__tag">{tags[2]}</span>
          <div className="xs-flow">
            <Nodes label="api" names={api} />
            <i className="xs-flow__link"><b className="xs-packet" /></i>
            <Nodes label="data" names={data} />
          </div>
        </div>

        <div className="xs-layer xs-layer--2">
          <span className="xs-layer__tag">{tags[1]}</span>
          <div className="xs-wire">
            <i className="xs-wire__bar"><b>{"<Toolbar>"}</b></i>
            <i className="xs-wire__side"><b>{"<Navigation>"}</b></i>
            <div className="xs-wire__grid">
              {CELLS.map((cell) => <i key={cell} />)}
              <b>{"<Grid> · 35 × <Cell>"}</b>
            </div>
          </div>
        </div>

        <div className="xs-layer xs-layer--1">
          <span className="xs-layer__tag">{tags[0]}</span>
          <Image src={cover} alt="" fill sizes="(max-width: 767px) 90vw, 40rem" className="object-cover object-top" />
        </div>
      </div>

      <div className="xs-gauge">
        <span className="xs-gauge__scale" />
        <span className="xs-gauge__value" />
      </div>
    </div>
  );
}
