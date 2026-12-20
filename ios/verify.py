"""Validate the actual Apple bundle inside a Simulator ZIP or a device IPA."""
import argparse
import plistlib
import zipfile


def verify(archive, device):
    prefix = ("Payload/" if device else "") + "RemoteBrowser.app/"
    platform = "iPhoneOS" if device else "iPhoneSimulator"
    with zipfile.ZipFile(archive) as bundle:
        if bundle.testzip() is not None:
            raise ValueError("Corrupt archive")
        info = plistlib.loads(bundle.read(prefix + "Info.plist"))
        if info.get("CFBundleSupportedPlatforms") != [platform]:
            raise ValueError(f"Expected a build for {platform}")
        if set(info.get("UIDeviceFamily", [])) != {1, 2}:
            raise ValueError("Both iPhone and iPad device families are required")
        required = {"UIInterfaceOrientation" + name for name in
                    ("Portrait", "PortraitUpsideDown", "LandscapeLeft", "LandscapeRight")}
        if set(info.get("UISupportedInterfaceOrientations~ipad", [])) != required:
            raise ValueError("Missing iPad orientations")
        if info.get("UIRequiresFullScreen"):
            raise ValueError("iPad window resizing requires multitasking support")
        binary = bundle.getinfo(prefix + info["CFBundleExecutable"])
        if binary.file_size == 0 or not (binary.external_attr >> 16) & 0o111:
            raise ValueError("Missing executable")
        if device and prefix + "embedded.mobileprovision" in bundle.namelist():
            raise ValueError("Unexpected provisioning profile in unsigned build")
    print(f"{platform} archive verified for iPhone and iPad")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("platform", choices=("simulator", "device"))
    parser.add_argument("archive")
    options = parser.parse_args()
    verify(options.archive, options.platform == "device")
