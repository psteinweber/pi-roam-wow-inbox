// A text field that also takes images, pasted or dropped, as every form here offers it.

import { Stack, TextArea } from "@earendil-works/elanor-react";
import type { RequestId } from "@earendil-works/pi-roam/v1";
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { useId } from "react";
import { ImageRow, ImageUploads, imageFiles, type useAttachReport, type useImages } from "./images.tsx";
import { messages } from "./messages.ts";
import type { Origin } from "./own.ts";
import styles from "./question-form.module.css";
import { sendOnKey } from "./send-key.ts";

export function WordsField(props: {
	readonly request: RequestId;
	/** Where the images go, for a request that names its conversation. */
	readonly origin?: Origin | undefined;
	readonly label: string;
	readonly text: string;
	readonly onText: (text: string) => void;
	/** Cmd+Enter or Ctrl+Enter in the field. */
	readonly onSend: () => void;
	readonly images: ReturnType<typeof useImages>;
	readonly report: ReturnType<typeof useAttachReport>[1];
	/** After a paste or a drop of images: whether all of them were taken. */
	readonly onImages: (taken: boolean) => void;
	readonly disabled: boolean;
}) {
	const { request, origin, label, text, onText, onSend, images, report, onImages, disabled } = props;
	const { t } = useMessages(messages);
	const id = useId();
	/** Takes the images of a paste or a drop; anything else stays the browser's. */
	const take = (data: DataTransfer, event: { preventDefault: () => void }) => {
		const files = imageFiles(data);
		if (files.length === 0) return;
		event.preventDefault();
		onImages(images.add(files));
	};
	return (
		<Stack align="stretch" gap="xxSmall">
			<label className={styles.label} htmlFor={id}>
				{label}
			</label>
			<TextArea
				disabled={disabled}
				id={id}
				onDragOver={(event) => {
					if (event.dataTransfer.types.includes("Files")) event.preventDefault();
				}}
				onDrop={(event) => take(event.dataTransfer, event)}
				onKeyDown={sendOnKey(onSend)}
				onPaste={(event) => take(event.clipboardData, event)}
				onValueChange={onText}
				placeholder={t("contextHint")}
				rows={2}
				value={text}
			/>
			{images.images.length > 0 && (
				<>
					<ImageRow disabled={disabled} images={images.images} remove={images.remove} />
					<ImageUploads origin={origin} report={report} request={request} />
				</>
			)}
		</Stack>
	);
}
