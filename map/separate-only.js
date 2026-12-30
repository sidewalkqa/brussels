function createSwitch() {
  const listeners = [];
  let on = false;
  return {
    isOn: () => on,
    set(next) {
      if (next === on) return;
      on = next;
      listeners.forEach(listener => listener());
    },
    onChange: (listener) => { listeners.push(listener); },
  };
}

export const separateOnly = createSwitch();
