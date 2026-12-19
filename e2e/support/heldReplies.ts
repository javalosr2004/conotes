import type { Page } from "@playwright/test";

export interface HeldReplies {
  hold: () => void;
  release: () => void;
}

export async function holdableReplies(page: Page): Promise<HeldReplies> {
  let holding = false;
  const held: (() => void)[] = [];
  await page.routeWebSocket(/\/socket/, (socket) => {
    const server = socket.connectToServer();
    server.onMessage((message) => {
      const pass = (): void => {
        socket.send(message);
      };
      if (holding) held.push(pass);
      else pass();
    });
  });
  return {
    hold: () => {
      holding = true;
    },
    release: () => {
      holding = false;
      for (const pass of held.splice(0)) pass();
    },
  };
}
