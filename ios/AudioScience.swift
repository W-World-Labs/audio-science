import SafariServices
import SwiftUI

struct Analyzer: UIViewControllerRepresentable {
    func makeUIViewController(context: Context) -> SFSafariViewController {
        SFSafariViewController(url: URL(string: "https://audio.myfastools.com/")!)
    }

    func updateUIViewController(_ controller: SFSafariViewController, context: Context) {}
}

@main
struct AudioScience: App {
    var body: some Scene {
        WindowGroup { Analyzer().ignoresSafeArea() }
    }
}
