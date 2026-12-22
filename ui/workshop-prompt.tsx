import {createRoot, type Root} from "react-dom/client";
import {PromptInput, type WorkshopPhoto} from "../components/ui/ai-chat-input";

export interface WorkshopPromptState {
  value: string;
  chips: string[];
  photos: WorkshopPhoto[];
  reply: string;
  kept: boolean;
  busy: boolean;
}

export interface WorkshopPromptHandlers {
  change: (value: string) => void;
  submit: () => void;
  removeChip: (index: number) => void;
  removePhoto: (index: number) => void;
  files: (files: File[]) => void;
}

// Mounts the floating change box. The workshop keeps the text, chips, and photos.
export function mountWorkshopPrompt(container: HTMLElement) {
  const root: Root = createRoot(container);
  const state: WorkshopPromptState = {value: "", chips: [], photos: [], reply: "", kept: false, busy: false};
  const handlers: WorkshopPromptHandlers = {
    change: () => {},
    submit: () => {},
    removeChip: () => {},
    removePhoto: () => {},
    files: () => {},
  };
  const render = () => {
    root.render(
      <PromptInput
        value={state.value}
        chips={state.chips}
        photos={state.photos}
        reply={state.reply}
        kept={state.kept}
        busy={state.busy}
        onChange={(value) => handlers.change(value)}
        onSubmit={() => handlers.submit()}
        onRemoveChip={(index) => handlers.removeChip(index)}
        onRemovePhoto={(index) => handlers.removePhoto(index)}
        onFiles={(files) => handlers.files(files)}
      />,
    );
  };
  render();
  return {
    set(partial: Partial<WorkshopPromptState>) {
      Object.assign(state, partial);
      render();
    },
    on<K extends keyof WorkshopPromptHandlers>(name: K, fn: WorkshopPromptHandlers[K]) {
      handlers[name] = fn;
    },
    focus() {
      container.querySelector("textarea")?.focus();
    },
    unmount() {
      root.unmount();
    },
  };
}
