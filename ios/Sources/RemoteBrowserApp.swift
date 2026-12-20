import SwiftUI

@main
struct RemoteBrowserApp: App {
    var body: some Scene {
        WindowGroup { ConnectionView() }
    }
}

private struct ConnectionView: View {
    @AppStorage("gatewayOrigin") private var lastOrigin = ""
    @Environment(\.dynamicTypeSize) private var typeSize
    @FocusState private var editingAddress: Bool
    @State private var address = ""
    @State private var session: Gateway?
    @State private var invalidAddress = false
    @State private var connectionError: String?
    @State private var attempt = UUID()
    private let accent = Color(red: 0.75, green: 0.65, blue: 1)

    var body: some View {
        Group {
            if let host = session {
                VStack(spacing: 0) {
                    HStack {
                        Label(host.url.host ?? "", systemImage: "lock.fill")
                            .lineLimit(1).truncationMode(.middle).font(.subheadline)
                        Spacer()
                        Button("Disconnect") { session = nil }
                            .frame(minHeight: 44)
                    }
                    .padding(.horizontal)
                    if let error = connectionError {
                        Spacer()
                        VStack(spacing: 16) {
                            Text("Couldn’t connect").font(.title2.bold())
                            Text(error).foregroundStyle(.secondary)
                            Button("Try again") {
                                attempt = UUID()
                                connectionError = nil
                            }.buttonStyle(.bordered)
                        }.padding().multilineTextAlignment(.center)
                        Spacer()
                    } else {
                        Viewer(host: host, error: $connectionError).id(attempt)
                    }
                }
            } else {
                GeometryReader { geometry in
                    // Base the layout on the available window, including Split View and Stage Manager.
                    let wide = geometry.size.width >= 780 && !typeSize.isAccessibilitySize
                    let layout = wide
                        ? AnyLayout(HStackLayout(alignment: .center, spacing: 44))
                        : AnyLayout(VStackLayout(alignment: .leading, spacing: 24))
                    ScrollView {
                        layout {
                            introduction
                            connectionForm
                                .padding(wide ? 24 : 0)
                                .background(
                                    Color.white.opacity(wide ? 0.05 : 0),
                                    in: RoundedRectangle(cornerRadius: 20)
                                )
                        }
                        .frame(maxWidth: wide ? 880 : 420)
                        .padding(24)
                        .frame(maxWidth: .infinity, minHeight: geometry.size.height)
                    }
                    .scrollDismissesKeyboard(.interactively)
                }.onAppear { address = lastOrigin }
            }
        }
        .background(Color(red: 0.08, green: 0.07, blue: 0.13).ignoresSafeArea())
        .preferredColorScheme(.dark).tint(accent)
    }

    private var introduction: some View {
        VStack(alignment: .leading, spacing: 16) {
            Image(systemName: "macwindow.on.rectangle")
                .font(.system(size: 46)).foregroundStyle(accent)
                .accessibilityHidden(true)
            Text("Remote Browser").font(.largeTitle.bold()).accessibilityAddTraits(.isHeader)
            Text("Enter the address of your trusted host. Sign in on the next screen.")
                .foregroundStyle(.secondary)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private var connectionForm: some View {
        VStack(alignment: .leading, spacing: 18) {
            VStack(alignment: .leading, spacing: 8) {
                Text("Host address").font(.subheadline.weight(.medium))
                TextField("https://browser.example.org", text: $address)
                    .accessibilityLabel("Host address")
                    .focused($editingAddress)
                    .keyboardType(.URL).textContentType(.URL)
                    .textInputAutocapitalization(.never).autocorrectionDisabled()
                    .submitLabel(.go).onSubmit(connect)
                    .padding().background(.white.opacity(0.08), in: RoundedRectangle(cornerRadius: 12))
                if invalidAddress {
                    Text("Use an HTTPS host and optional port. Remove any path, credentials or invite.")
                        .font(.footnote).foregroundStyle(.orange)
                }
            }
            Button(action: connect) {
                Label("Connect", systemImage: "arrow.right").frame(maxWidth: .infinity)
            }
            .buttonStyle(.borderedProminent).controlSize(.large)
            .foregroundStyle(Color.black).fontWeight(.semibold)
            Label("Disconnecting clears this web session.", systemImage: "lock.shield")
                .font(.footnote).foregroundStyle(.secondary)
        }
        .frame(maxWidth: .infinity)
    }

    private func connect() {
        guard let host = Gateway(address) else {
            editingAddress = true
            invalidAddress = true
            return
        }
        invalidAddress = false
        connectionError = nil
        lastOrigin = host.url.absoluteString
        session = host
    }
}
