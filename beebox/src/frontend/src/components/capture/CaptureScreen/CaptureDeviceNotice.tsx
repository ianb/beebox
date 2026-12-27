/**
 * Says that capture is using a default device because the saved one is not
 * connected. It cannot be dismissed: it stays while the default is in use, so
 * nobody records with a microphone they did not expect. Always mounted, so a
 * screen reader hears a line appear.
 */
export function CaptureDeviceNotice({ camera, microphone }: { camera: boolean; microphone: boolean }) {
  return (
    <div role="status">
      {camera ? <Line device="camera" /> : null}
      {microphone ? <Line device="microphone" /> : null}
    </div>
  );
}

function Line({ device }: { device: "camera" | "microphone" }) {
  return (
    <p className="mx-4 my-2 rounded-lg bg-gray-800 px-3 py-2 text-sm text-gray-100">
      Your saved {device} is not connected. Using the default {device}.
    </p>
  );
}
