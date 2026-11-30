// Draws kuron's icon (the 空 mark on violet) as a 1024 px PNG: swift icon.swift out.png
import Cocoa

let size = 1024.0
let image = NSImage(size: NSSize(width: size, height: size))
image.lockFocus()
let inset = size * 0.1
let rect = NSRect(x: inset, y: inset, width: size - 2 * inset, height: size - 2 * inset)
NSColor(calibratedRed: 0.357, green: 0.247, blue: 0.816, alpha: 1).setFill()
NSBezierPath(roundedRect: rect, xRadius: size * 0.18, yRadius: size * 0.18).fill()
let style = NSMutableParagraphStyle()
style.alignment = .center
let font = NSFont(name: "HiraginoSans-W6", size: size * 0.46) ?? NSFont.boldSystemFont(ofSize: size * 0.46)
let text = NSAttributedString(string: "空", attributes: [.font: font, .foregroundColor: NSColor.white, .paragraphStyle: style])
let h = text.size().height
text.draw(in: NSRect(x: 0, y: (size - h) / 2 - size * 0.02, width: size, height: h))
image.unlockFocus()
guard let tiff = image.tiffRepresentation, let rep = NSBitmapImageRep(data: tiff), let png = rep.representation(using: .png, properties: [:]) else { exit(1) }
try! png.write(to: URL(fileURLWithPath: CommandLine.arguments[1]))
