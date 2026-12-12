import Link from "next/link";
import { Block, listBox, Nothing, Notice, Page, textLink } from "@/src/ui/parts";
import type { InboxCard, NotificationsData, PushReceiver } from "../types";
import { PushToggle } from "./PushToggle";

const KIND: Record<InboxCard["kind"], string> = { question: "Frage", approval: "Freigabe", acceptance: "Abnahme", waiting: "Wartet", stuck: "Hängt" };

const time = (seconds: number) => new Intl.DateTimeFormat("de-DE", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Berlin" }).format(new Date(seconds * 1000));

function Card({ card }: { card: InboxCard }) {
  return (
    <li className="flex flex-col gap-1 px-4 py-3">
      <p className="text-xs text-muted-foreground">
        {KIND[card.kind]}
        {card.projectName ? ` · ${card.projectName}` : null} · seit {time(card.since)}
        {card.deadline ? ` · verfällt ${time(card.deadline)}` : null}
      </p>
      <p className="text-sm">
        <Link href={card.href} className="font-medium underline-offset-4 hover:underline">
          {card.subject}
        </Link>
      </p>
      <p className="text-sm">{card.question}</p>
      {card.options.length ? <p className="text-xs text-muted-foreground">Zur Wahl: {card.options.join(" · ")}</p> : null}
      {card.recommendation ? <p className="text-xs">Empfehlung: {card.recommendation}</p> : null}
      {card.consequence ? <p className="text-xs text-muted-foreground">{card.consequence}</p> : null}
    </li>
  );
}

function Receivers({ receivers }: { receivers: PushReceiver[] }) {
  if (!receivers.length) return <Nothing>Noch kein Browser. Schalte die Benachrichtigungen oben auf jedem Gerät ein, das dich erreichen soll.</Nothing>;
  return (
    <ul className={listBox}>
      {receivers.map((receiver) => (
        <li key={receiver.id} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-4 py-3">
          <p className="text-sm">{receiver.label ?? "Browser"}</p>
          <p className="text-xs text-muted-foreground">
            seit {time(receiver.createdAt)}
            {receiver.lastOkAt ? ` · zuletzt zugestellt ${time(receiver.lastOkAt)}` : " · noch nichts zugestellt"}
            {receiver.failures ? ` · ${receiver.failures} Fehlversuche` : null}
          </p>
        </li>
      ))}
    </ul>
  );
}

/** /settings/notifications: the decision inbox and the browsers its pushes reach (PL6). */
export function NotificationsPage({ data }: { data: NotificationsData }) {
  return (
    <Page title="Benachrichtigungen" intro="Was auf dich wartet, an einem Ort. Jede neue Karte kommt als Benachrichtigung auf deine Geräte; eine Frage mit Empfehlung beantwortest du mit einem Tipp.">
      <Block title="Dieser Browser">
        {data.push.publicKey ? null : <Notice tone="error">Die Agenten-API kann noch keine Benachrichtigungen schicken: Ihre Schlüsselablage ist nicht eingerichtet.</Notice>}
        <PushToggle publicKey={data.push.publicKey} />
      </Block>
      <Block title={`Postfach (${data.inbox.length})`} hint="Fragen, Freigaben, Abnahmen und Tickets, die ohne dich nicht weitergehen. Gebaut aus den Daten, nicht aus dem Text eines Modells.">
        {data.inbox.length ? (
          <ul className={listBox}>
            {data.inbox.map((card) => (
              <Card key={card.id} card={card} />
            ))}
          </ul>
        ) : (
          <Nothing>Nichts wartet auf dich.</Nothing>
        )}
      </Block>
      <Block title="Empfänger" hint={<>Jeder Browser, der Benachrichtigungen bekommt. Morgens um sieben kommt der Tagesbericht. Die Arbeit selbst steht im <Link href="/" className={textLink}>Büro</Link>.</>}>
        <Receivers receivers={data.push.subscriptions} />
      </Block>
    </Page>
  );
}
