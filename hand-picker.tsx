// "Hand off to…": one searchable list of the agent that asked, the people who may answer, and other sessions.
//
// It is a page of Pi Roam's own command menu, which brings the search field, the keyboard and the sheet on a phone. The
// menu closes before a pick runs, so the picks belong to the form that opened it.

import { Button } from "@earendil-works/elanor-react";
import { type PersonId, type RequestId, RolePlaces } from "@earendil-works/pi-roam/v1";
import {
	ForumIcon,
	PersonIcon,
	ReplyIcon,
	useAction,
	useHeld,
	useHost,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import {
	CommandGroup,
	CommandItem,
	useCommandMenuQuery,
	useOpenCommandMenu,
} from "@earendil-works/pi-roam/v1/web/commands";
import { useEffect, useMemo, useRef, useState } from "react";
import type { SessionTarget } from "./hand-off.ts";
import { messages } from "./messages.ts";
import { type Origin, TaskGiving } from "./own.ts";
import { EVERY_SESSION, finds, foundSessions, sessionsOf } from "./targets.ts";

export type Receiver = { readonly person: PersonId; readonly name: string };
export type HandTarget = "back" | { readonly to: Receiver } | { readonly into: SessionTarget };

/** The most sessions shown at once: the search finds the others. */
const SHOWN_MAX = 30;
const LIST = ["list"] as const;

type Props = {
	readonly request: RequestId;
	readonly origin: Origin;
	/** The asking session's name; `""` when the person can't see it. */
	readonly asker: string;
	readonly hasImages: boolean;
	readonly onPick: (target: HandTarget) => void;
};

export function HandOffButton({ disabled, ...props }: Props & { readonly disabled: boolean }) {
	const { t } = useMessages(messages);
	const open = useOpenCommandMenu();
	// The form may have been drawn anew while the menu was open.
	const pick = useRef(props.onPick);
	useEffect(() => {
		pick.current = props.onPick;
	});
	const onPick = (target: HandTarget) => pick.current(target);
	// Without Pi Roam's command menu there is no list; giving it back needs none.
	const press = () =>
		open === undefined ? onPick("back") : open({ title: t("handOff"), page: <Targets {...props} onPick={onPick} /> });
	return (
		<Button disabled={disabled} hierarchy="tertiary" onClick={press} type="button">
			{open === undefined ? backTo(t, props.asker) : t("handOff")}
		</Button>
	);
}

type Say = { (key: "backToAgent"): string; (key: "backTo", session: string): string };
const backTo = (t: Say, asker: string) => (asker === "" ? t("backToAgent") : t("backTo", asker));

function Targets({ request, origin, asker, hasImages, onPick }: Props) {
	const { t } = useMessages(messages);
	const query = useCommandMenuQuery();
	const people = usePeople(request);
	const places = useHeld(RolePlaces, EVERY_SESSION, LIST);
	const rows = places.kind === "ready" ? places.held.data.list.rows : undefined;
	const sessions = useMemo(() => sessionsOf(rows ?? [], origin.session), [rows, origin.session]);
	const back = backTo(t, asker);
	const others = people === "failed" ? [] : (people ?? []).filter(({ name }) => finds(query, name));
	const found = foundSessions(sessions, query);
	return (
		<>
			{finds(query, back) && (
				<CommandGroup title={messages.message("handAgent")}>
					<CommandItem hint={t("backHint")} icon={ReplyIcon} onPick={() => onPick("back")} title={back} />
				</CommandGroup>
			)}
			{(others.length > 0 || people === "failed") && (
				<CommandGroup title={messages.message(hasImages ? "handPeopleImages" : "handPeople")}>
					{people === "failed" && <CommandItem disabled onPick={() => {}} title={t("handPeopleFailed")} />}
					{others.map((to) => (
						<CommandItem icon={PersonIcon} key={to.person} onPick={() => onPick({ to })} title={to.name} />
					))}
				</CommandGroup>
			)}
			{(found.length > 0 || places.kind === "failed") && (
				<CommandGroup title={messages.message(hasImages ? "handSessionsImages" : "handSessions")}>
					{places.kind === "failed" && <CommandItem disabled onPick={() => {}} title={places.error} />}
					{found.slice(0, SHOWN_MAX).map(({ session, name, project }) => (
						<CommandItem
							hint={project === "" ? undefined : project}
							icon={ForumIcon}
							key={session}
							onPick={() => onPick({ into: { session, name } })}
							title={name}
						/>
					))}
					{found.length > SHOWN_MAX && (
						<CommandItem disabled onPick={() => {}} title={t("handMore", found.length - SHOWN_MAX)} />
					)}
				</CommandGroup>
			)}
		</>
	);
}

/** The others who may answer the task, asked while the list shows. */
function usePeople(request: RequestId): readonly Receiver[] | "failed" | undefined {
	const host = useHost();
	const { overlap } = useAction();
	const [people, setPeople] = useState<readonly Receiver[] | "failed">();
	useEffect(() => {
		let current = true;
		void overlap((context) =>
			host.root(async (ctx) => (await ctx.get(TaskGiving, {})).people({ request }, ctx), context),
		).then((read) => {
			if (current) setPeople(read.kind === "done" ? read.value : "failed");
		});
		return () => {
			current = false;
		};
	}, [host, overlap, request]);
	return people;
}
