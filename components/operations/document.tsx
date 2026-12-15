import { Fragment } from "react";
import { join } from "node:path";
import {
  Document,
  Font,
  Page,
  StyleSheet,
  Text,
  View,
  renderToBuffer,
} from "@react-pdf/renderer";

const fontDirectory = join(process.cwd(), "app/incident-response/pdf/fonts");
Font.register({
  family: "Plex Arabic",
  fonts: [
    { src: join(fontDirectory, "Regular.woff") },
    { src: join(fontDirectory, "SemiBold.woff"), fontWeight: 600 },
  ],
});

const styles = StyleSheet.create({
  page: {
    fontFamily: "Plex Arabic",
    fontSize: 11,
    color: "#203c3a",
    paddingHorizontal: 44,
    paddingTop: 36,
    paddingBottom: 48,
    textAlign: "right",
    direction: "rtl",
  },
  header: {
    borderBottomWidth: 1,
    borderBottomColor: "#30756c",
    paddingBottom: 10,
    marginBottom: 12,
  },
  title: { fontSize: 20, fontWeight: 600, color: "#154e48", marginVertical: 4 },
  heading: {
    fontSize: 13,
    fontWeight: 600,
    color: "#155f55",
    marginTop: 10,
    marginBottom: 4,
  },
  paragraph: { lineHeight: 1.55 },
  footer: {
    position: "absolute",
    bottom: 20,
    right: 44,
    left: 44,
    fontSize: 9,
    color: "#516562",
  },
});
export function renderDocument({
  title,
  status,
  metadata,
  blocks,
}: {
  title: string;
  status: string;
  metadata: string[];
  blocks: { label: string; text: string }[];
}) {
  return renderToBuffer(
    <Document title={title} author="مدار" subject={status} language="ar">
      <Page size="A4" style={styles.page}>
        <View style={styles.header} wrap={false}>
          <Text>مدار</Text>
          <Text style={styles.title}>{title}</Text>
          <Text>{status}</Text>
          {metadata.map((line, i) => (
            <Text key={i}>{line}</Text>
          ))}
        </View>
        {blocks.map(({ label, text }) => (
          <Fragment key={label}>
            <Text style={styles.heading} minPresenceAhead={52}>
              {label}
            </Text>
            <Text style={styles.paragraph}>{text}</Text>
          </Fragment>
        ))}
        <Text
          style={styles.footer}
          fixed
          render={({ pageNumber, totalPages }) =>
            `${status}    ·    صفحة ${pageNumber} من ${totalPages}`
          }
        />
      </Page>
    </Document>,
  );
}
