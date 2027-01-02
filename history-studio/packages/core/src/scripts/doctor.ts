import { formatDoctorReport, runDoctor } from "../doctor/doctor.js";

const report = runDoctor();
console.log(formatDoctorReport(report));
if (!report.ok) {
  process.exit(1);
}
