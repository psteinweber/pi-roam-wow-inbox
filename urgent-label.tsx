// The red "Urgent" label.

import { Chip } from "@earendil-works/elanor-react";
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { messages } from "./messages.ts";
import styles from "./urgent-label.module.css";

export function UrgentLabel({ className = "" }: { readonly className?: string | undefined }) {
	const { t } = useMessages(messages);
	return (
		<Chip.Root className={`${styles.urgent} ${className}`} density="compact" semantic="negative" variant="soft">
			<Chip.Label>{t("urgent")}</Chip.Label>
		</Chip.Root>
	);
}
