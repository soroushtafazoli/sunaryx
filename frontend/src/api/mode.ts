/** Selected when the frontend starts; requests never change the source. */
export const USE_MOCKS = import.meta.env.MODE === 'demo' || import.meta.env.VITE_USE_MOCKS === 'true';
