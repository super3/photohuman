// Types of src/photohuman.js, the interface for other pages. Explained with examples in docs/API.md.

export type ErrorCode =
  /** create(): the element was not found, or it cannot hold others (a canvas, an image). */ | 'no-element'
  /** The browser has no WebGL 2, or it is switched off. */ | 'no-webgl2'
  /** The graphics chip cannot draw in high precision. */ | 'no-float-targets'
  /** The graphics chip cannot run the programs that draw a person, or a part of one. */ | 'no-shaders'
  /** A file could not be downloaded. */ | 'network'
  /** Nobody has this id. */ | 'unknown-person'
  /** Unknown setting, or a value it cannot have. */ | 'bad-setting'
  /** Another argument is wrong. */ | 'bad-value'
  /** The text could not be spoken. */ | 'speech'
  /** The graphics chip dropped the picture: destroy() and create() again. */ | 'lost'
  /** The person has been destroyed. */ | 'destroyed'
  | 'failed';

export class PhotohumanError extends Error { readonly name: 'PhotohumanError'; readonly code: ErrorCode; }

export interface PersonInfo { id: string; name: string; about: string; /** Address of a small portrait. */ picture: string; }
export type View = 'face' | 'chest' | 'body';
export type Feeling = 'Neutral' | 'Smile' | 'Laugh' | 'Surprise' | 'Sad' | 'Angry' | 'Disgust' | 'Doubt' | (string & {});
/** One value, or a group of them: { 'hair.length': 1.2 } and { hair: { length: 1.2 } } mean the same. */
export interface Settings { [key: string]: number | string | boolean | number[] | null | Settings; }

export interface Camera {
  /** 'face', 'chest' or 'body'; null once somebody has zoomed or moved the picture. */ view: View | null;
  /** Degrees around the person: 0 = from the front, above 0 = from their left. */ yaw: number;
  /** Degrees from above (below 0: from below). */ pitch: number;
  /** Metres of the person that fit into the picture. */ span: number;
  /** Focal length in full-frame millimetres. */ lens: number;
  /** The point in the middle of the picture, in metres; [0, 0, 0] is the floor between the feet. */ target: [number, number, number];
}

export interface CreateOptions {
  /** Id from people(). Left out: the one named in `settings`, or the first. */ person?: string;
  /** Settings to start with, or the text that "Copy settings" in the app gives. */ settings?: Settings | string;
  /** Default: { view: 'face', yaw: 16 }. */ camera?: Partial<Camera>;
  feeling?: Feeling;
  /** true: drag, wheel, pinch and keys move the camera. 'turn': they can only turn the person, by dragging or with the arrow keys, and the page can still be scrolled. Default false. */ controls?: boolean | 'turn';
  /** 'auto' (default) follows the speed of the device. A number is a fixed share of the element's pixels. */ quality?: 'auto' | 'low' | 'medium' | 'high' | number;
  /** What screen readers say. Default: the person's name. */ label?: string;
  /** Address of the assets folder, if it is not beside src. */ assets?: string;
  /** Calls the creation off. */ signal?: AbortSignal;
  /** 0 to 1. */ onProgress?: (share: number) => void;
}

export interface Option {
  key: string; label: string; /** 'color': a text like '#8e2f2b', or one of `choices`. */ type: 'number' | 'choice' | 'boolean' | 'color' | 'string' | 'list'; value: number | string | boolean | number[] | null;
  min?: number; max?: number; choices?: { value: number | string | boolean | number[]; label: string }[];
}

export interface PictureOptions {
  /** Pixels, 16 to 4096. One alone keeps the shape of the element; none: 1600 on the longer side. */ width?: number; height?: number;
  /** 'live' is the present frame at once; the others are rendered like the app's photos. Default 'fine'. */ quality?: 'live' | 'quick' | 'fine' | 'finest';
  /** Default 'image/png'. */ type?: 'image/png' | 'image/jpeg' | 'image/webp';
  signal?: AbortSignal; onProgress?: (share: number) => void;
}

export interface Events {
  /** Somebody else is shown now. */ person: { id: string; name: string };
  /** What the voice is doing, with a sentence to show if you like. */ speech: { state: 'idle' | 'loading' | 'speaking' | 'error' | (string & {}); text: string; progress: number | null };
  /** The visitor has let go of the camera. */ camera: Camera;
  /** Something failed outside a call. fatal: the picture has stopped, and only destroy() is left; otherwise a part was left out and the rest goes on. */ error: { code: ErrorCode; message: string; fatal: boolean };
}

export interface Person {
  readonly current: { id: string; name: string };
  readonly people: PersonInfo[];
  readonly voices: { id: string; name: string; about: string }[];
  readonly feelings: string[];
  readonly moves: { id: string; name: string }[];
  /** Parts that could not be loaded or drawn, normally none. */ readonly missing: string[];

  /** Shows somebody else, in their own hair and clothes. Resolves when all of it is there. The newest call wins: those before it are dropped and end as it does, with whoever is shown then or with its error. */ choose(id: string): Promise<{ id: string; name: string }>;
  /** Changes settings. One wrong key or value: an error, and nothing is changed. Numbers outside the range are moved to its end. */ set(settings: Settings | string): Promise<void>;
  get(key: string): number | string | boolean | number[] | null;
  /** What differs from the person's own settings; give it to set() or create() again. */ settings(): Settings;
  /** Every setting with its present value and what it may be. */ options(): Option[];

  /** Speaks (English, up to 2,000 characters) and resolves at the end. 'silent': the lips moved without sound. 'stopped': stop(), another say() or destroy() came first. */
  say(text: string, options?: { voice?: string }): Promise<'spoken' | 'silent' | 'stopped'>;
  stop(): void;
  /** strength: 0 to 1.5, default 1. */ feel(feeling?: Feeling, strength?: number): void;
  /** At the viewer, around, straight ahead, at an element of the page, or at a point as in a mouse event (clientX, clientY). */ look(at?: 'viewer' | 'around' | 'ahead' | Element | { x: number; y: number }): void;
  /** A nod or another movement from `moves`. */ move(id: string): void;

  camera(): Camera;
  /** Resolves when the camera has arrived. seconds: default 0.9, 0 = at once. */ camera(to: Partial<Camera> & { seconds?: number }): Promise<void>;
  picture(options?: PictureOptions): Promise<Blob>;

  /** Returns a function that stops listening. */ on<K extends keyof Events>(event: K, listener: (detail: Events[K]) => void): () => void;
  /** Takes the person away and gives back memory, graphics chip, sound and workers. */ destroy(): void;
}

/** Puts a person into an element (or the first one that a selector finds). Resolves once they can be seen. */
export function create(where: string | Element, options?: CreateOptions): Promise<Person>;
/** Who can be shown. Loads only the list. */
export function people(options?: { assets?: string }): Promise<PersonInfo[]>;
