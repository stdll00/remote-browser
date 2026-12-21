# Use a local microphone with a remote Web app

The [container host](containers.md) runs the page in Chromium. Your local browser captures
your microphone only after you choose to share. The remote page can use the audio through
`navigator.mediaDevices.getUserMedia({ audio: true })`.

## Connect privately

The gateway listens at <http://localhost:8080> on the host. For a second device, use an HTTPS
reverse proxy that preserves the Host header and supports WebSocket upgrades. Restrict access
to your private network or VPN and use a certificate the viewing browser trusts.
See [deployment](deployment.md). Avoid exposing ports 8080 or 9222 to the network.

For a Mac or PC client with SSH access already configured to the host, a local tunnel also works.
Replace the account and hostname with yours. Keep this command running on the viewing device.

```sh
ssh -N -L 127.0.0.1:8080:127.0.0.1:8080 user@host
```

Open <http://localhost:8080> on the viewing device. Microphone capture requires a secure
context in the viewer. Plain HTTP on a LAN address does not qualify.

## Start and stop

1. Sign in as the driver using a current desktop browser with AudioWorklet support.
2. Navigate the remote tab to a trusted HTTPS Web app. Choose **Share mic** in the viewer
   toolbar. Verify the exact site in the prompt, confirm, then grant the viewer access to
   your local microphone. Declining either step leaves audio off.
3. Wait for the red **Stop mic** button. Use the site's voice or record button.
   If it offers a device selector, select **Remote Browser microphone**.
4. Choose **Stop mic** when finished. Sharing also ends on reload, tab or document changes,
   driver transfer, disconnect, loss of the input device or hiding the viewer. Reconnecting
   requires fresh consent. Keep the viewer in the foreground.

Only share with a site and a host you trust. The site and the host can process and retain
what you say. Other viewers can see transcripts or results in the shared page. The relay
does not record the audio, add it to DOM replay or broadcast it to other viewers. It sends
24 kHz mono PCM in 40 ms packets over the authenticated WebSocket. The gateway checks the
driver, active tab, origin, document and stream ID. Congested links can drop audio. Closing
the application alone may leave capture active until you press **Stop mic**.

## Hear incoming calls

Choose **Sound** in the viewer toolbar, then start playback or a call on the remote
page. **Mute** turns off incoming audio independently of **Stop mic**. Use headphones
to reduce acoustic echo. Only the current driver can subscribe to the active tab.
Switching tabs or losing control turns playback off.

The host taps playing, unmuted HTML audio and video in the top-level document,
including audio-only MediaStreams attached after a call starts. The return path uses
live 24 kHz mono PCM over the authenticated connection, with a short playback buffer.
It does not capture system sound. Protected content, cross-origin media without
capture permission, embedded players and apps that synthesize audio directly through
Web Audio may be silent. If the call service cannot connect from the host, there is
no incoming stream to play.

## Compatibility

This preview provides a virtual audio input to the top-level Web page. It has no OS-wide
microphone or camera forwarding. Cross-origin widgets, combined video and audio requests,
strict hardware constraints, native speech APIs and sites that require physical device
permission checks may be incompatible. Site permission policy still applies. Test first in
a desktop browser. The preview Android WebView and Echo Show Silk have no verified mic support.

Browser-side JavaScript and WebAssembly run on the host. Services using their own servers still
run inference there. See the [host WebGPU check](gpu.md) for the native Windows and
experimental NVIDIA container options. The standard images request no GPU.
A faster host does not guarantee faster speech recognition. The microphone test uses a synthetic
signal and a local Web app. A Muse call reached the call screen during testing, but
the service reported a connection error before an incoming audio track arrived.
