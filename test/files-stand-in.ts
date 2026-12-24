// Stands in for Pi Roam's `Files` on the machine a session works on, and for the session's agent, which says where.
import { allow, constant, deny, epochNow, invalid, lastName, ordered } from "@earendil-works/pi-roam/v1";
import { Machine, type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { Files } from "@earendil-works/pi-roam/v1/files";
import { AgentKind, ConversationInfo, ConversationSetting, SubagentRow } from "@earendil-works/pi-roam/v1/sessions";
import { ids, ROOT_CONVERSATION } from "@earendil-works/pi-roam/v1/testing";
import { type StandIn, standIn, standInRows } from "@earendil-works/pi-roam/v1/testing/page";

const DEVICE = ids.thing("device", ThisDevice);

/** What each full path is: its bytes, or why it isn't read. */
export type Disk = Readonly<Record<string, Uint8Array | "refused">>;

const unused = async () => {
	throw invalid("args", "unused");
};

export type FilesStandIn = ReturnType<typeof filesStandIn>;

export function filesStandIn(disk: Disk, access = true) {
	/** Every path asked of the server, and every address fetched. */
	const asked: string[] = [];
	const modified = epochNow();
	const fetched: string[] = [];
	const order = { key: ["conversation"], order: ["conversation"] } as const;
	const settings = standInRows("settings", ordered(ConversationSetting, order), []);
	const conversations = standInRows("conversations", ordered(ConversationInfo, order), []);
	const subagents = standInRows("subagents", ordered(SubagentRow, order), []);
	const serve: StandIn[] = [
		settings,
		conversations,
		subagents,
		standIn(AgentKind, ({ self }) => {
			return {
				conversations: conversations.list(self, "conversations").value,
				model: constant(null),
				// An id as a machine has it.
				location: constant({ machine: DEVICE as unknown as MachineId, folder: ids.folder("/work") }),
				settings: settings.list(self, "settings").value,
				main: constant(ROOT_CONVERSATION),
				subagents: subagents.list(self, "subagents").value,
				archivedSubagents: subagents.list(self, "archivedSubagents").value,
				setModel: unused,
				moveLocation: unused,
				setCompaction: unused,
				setMain: unused,
				addAgent: unused,
				setTools: unused,
				archiveAgent: unused,
			};
		}),
		{
			serve: (host) =>
				host.serve(
					Files,
					() => {
						const read = (path: string) => {
							const bytes = disk[path];
							if (bytes === undefined || bytes === "refused") throw invalid("args", `no ${path}`);
							return bytes;
						};
						return {
							home: constant({
								kind: "found" as const,
								home: ids.folder("/home/me"),
								scratch: "/home/me/scratch",
							}),
							access: constant({ kind: "use" as const }),
							info: async ({ path }) => {
								asked.push(path);
								const { length: size } = read(path);
								return { name: lastName(path), path, kind: "file" as const, size, modified };
							},
							download: async ({ path }) => {
								read(path);
								return { url: `/download${path}` };
							},
							refresh: unused,
							folder: unused,
							makeFolder: unused,
							nearestFolder: unused,
							search: unused,
							complete: unused,
							read: unused,
							page: unused,
							upload: unused,
							attach: unused,
							entry: unused,
						};
					},
					{ admit: () => constant(access ? allow({ access: "use" as const }) : deny("no access")) },
				),
		},
	];
	return {
		asked,
		fetched,
		serve,
		things: [
			{ thing: ids.thing("agent", AgentKind), kind: AgentKind.name, name: "Agent", ticks: ["read"] },
			{
				thing: DEVICE,
				kind: ThisDevice.name,
				name: "This device",
				implements: Machine.name,
				ticks: ["use", "read"],
			},
		],
		/** jsdom fetches and decodes nothing. After the page is there; answers its undoing. */
		install() {
			const before = globalThis.fetch;
			globalThis.fetch = (async (url: string) => {
				fetched.push(url);
				const bytes = disk[url.replace("/download", "")];
				return bytes === undefined || bytes === "refused"
					? new Response(null, { status: 403 })
					: new Response(bytes as Uint8Array<ArrayBuffer>);
			}) as typeof fetch;
			class Decoded {
				naturalWidth = 640;
				naturalHeight = 480;
				onload?: () => void;
				set src(_: string) {
					queueMicrotask(() => this.onload?.());
				}
			}
			Object.defineProperty(window, "Image", { value: Decoded, configurable: true, writable: true });
			return () => {
				globalThis.fetch = before;
			};
		},
	};
}
