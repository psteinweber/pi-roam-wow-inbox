// The quiet Snooze control of every open item: a menu of times, a date field for a chosen day, and once snoozed, when the
// item comes back.

import { Button, Stack, Text } from "@earendil-works/elanor-react";
import { type EpochMs, epochNow, epochPlus, type RequestId } from "@earendil-works/pi-roam/v1";
import { Menu, useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import { messages } from "./messages.ts";
import { DAY_MS } from "./own.ts";
import menu from "./snooze-menu.module.css";
import { dayOf, pickIn, SNOOZE_CHOICES, type Span, spansOf, spansOn } from "./snooze-times.ts";
import { useSnooze, useSnoozes } from "./snoozes.ts";
import styles from "./task-form.module.css";

const WORDS = {
	today: "snoozeToday",
	tomorrow: "snoozeTomorrow",
	nextWeek: "snoozeNextWeek",
	nextMonth: "snoozeNextMonth",
} as const;

export function SnoozeMenu(props: {
	readonly request: RequestId;
	/** The latest it may come back. */
	readonly latest: EpochMs;
	readonly disabled: boolean;
}) {
	const { request, latest, disabled } = props;
	const { t } = useMessages(messages);
	const { until, asleep, set } = useSnooze(request);
	const { snoozes } = useSnoozes();
	const action = useAction();
	const [picking, setPicking] = useState(false);
	const [refused, setRefused] = useState(false);
	const [spans, setSpans] = useState<readonly Span[]>([]);
	if (set === undefined) return null;
	const write = (at: EpochMs) => action.run((ctx) => set(request, at, ctx));
	const snooze = async (chosen: readonly Span[]) => {
		const others = snoozes.filter((each) => each.request !== request).map((each) => each.until);
		const at = pickIn(chosen, others);
		if (at === undefined) return;
		const result = await write(at);
		if (result.kind === "done") setPicking(false);
	};
	const now = epochNow();
	// The last minute it may be snoozed to, for the words: midnight reads as the day after.
	const limit = epochPlus(latest, -60_000);
	if (asleep && until !== undefined)
		return (
			<Stack align="center" direction="row" gap="small" wrap="wrap">
				<Text className={styles.quiet}>{t("backAt", until)}</Text>
				<Button
					disabled={disabled}
					hierarchy="tertiary"
					onClick={() => void write(epochNow())}
					pending={action.pending}
					type="button"
				>
					{t("bringBack")}
				</Button>
			</Stack>
		);
	if (picking)
		return (
			<Stack align="center" direction="row" gap="small" wrap="wrap">
				<input
					aria-invalid={refused}
					aria-label={t("snoozeDate")}
					className={styles.date}
					disabled={disabled || action.pending}
					max={dayOf(latest)}
					min={dayOf(epochPlus(now, DAY_MS))}
					onChange={({ currentTarget: { value } }) => {
						const found = spansOn(value, epochNow(), latest);
						setSpans(found);
						setRefused(value !== "" && found.length === 0);
					}}
					onKeyDown={(event) => {
						// In a question's form, Enter would send the answer.
						if (event.key !== "Enter") return;
						event.preventDefault();
						if (!action.pending) void snooze(spans);
					}}
					type="date"
				/>
				<Button
					disabled={disabled || spans.length === 0}
					hierarchy="secondary"
					onClick={() => void snooze(spans)}
					pending={action.pending}
					type="button"
				>
					{t("snooze")}
				</Button>
				<Button hierarchy="tertiary" onClick={() => setPicking(false)} type="button">
					{t("cancel")}
				</Button>
				{refused && <Text role="alert">{t("snoozeDateRefused", limit)}</Text>}
			</Stack>
		);
	if (choicesAt(now, latest).length === 0) return null;
	return (
		<Stack align="start" gap="xxSmall">
			<Menu.Root>
				<Menu.Trigger
					render={<Button disabled={disabled} hierarchy="tertiary" pending={action.pending} type="button" />}
				>
					{t("snooze")}
				</Menu.Trigger>
				<Menu.Portal>
					<Menu.Positioner align="start" sideOffset={4}>
						<Menu.Popup>
							<Choices
								latest={latest}
								onDate={() => {
									setRefused(false);
									setSpans([]);
									setPicking(true);
								}}
								onSpans={(chosen) => void snooze(chosen)}
							/>
						</Menu.Popup>
					</Menu.Positioner>
				</Menu.Portal>
			</Menu.Root>
			{action.error !== undefined && <Text role="alert">{t("snoozeFailed")}</Text>}
		</Stack>
	);
}

function choicesAt(now: EpochMs, latest: EpochMs) {
	return SNOOZE_CHOICES.flatMap((choice) => {
		const spans = spansOf(choice, now, latest);
		return spans.length === 0 ? [] : [{ choice, spans }];
	});
}

/** The menu's lines. They are made when it opens, so the times are right in a form that was open for hours. */
function Choices(props: {
	readonly latest: EpochMs;
	readonly onSpans: (spans: readonly Span[]) => void;
	readonly onDate: () => void;
}) {
	const { latest, onSpans, onDate } = props;
	const { t } = useMessages(messages);
	const [now] = useState(epochNow);
	const choices = choicesAt(now, latest);
	return (
		<>
			{choices.map(({ choice, spans }) => (
				<Menu.Item key={choice} onClick={() => onSpans(spans)}>
					<span className={menu.choice}>
						{t(WORDS[choice])} <span className={menu.when}>{t("snoozeBack", choice, spans)}</span>
					</span>
				</Menu.Item>
			))}
			{spansOn(dayOf(epochPlus(now, DAY_MS)), now, latest).length > 0 && (
				<Menu.Item onClick={onDate}>{t("snoozeDate")}</Menu.Item>
			)}
			{/* "Later today" also goes in the evening, which is no limit of the item's. */}
			{!choices.some(({ choice }) => choice === "nextMonth") && (
				<Menu.Group>
					<Menu.GroupLabel className={menu.limit}>{t("snoozeLimit", epochPlus(latest, -60_000))}</Menu.GroupLabel>
				</Menu.Group>
			)}
		</>
	);
}
