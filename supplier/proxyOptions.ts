import fs from 'node:fs';
import path from 'node:path';

const config = JSON.parse(
	fs.readFileSync(path.resolve(import.meta.dirname, '../../../sites/common_site_config.json'), 'utf8'),
);
const { webserver_port } = config;

export default {
	'^/(app|desk|api|assets|files|private|printview|login)': {
		target: `http://127.0.0.1:${webserver_port}`,
		ws: true,
		router: function (req: { headers: { host?: string } }) {
			const site_name = (req.headers.host || '').split(':')[0];
			return `http://${site_name}:${webserver_port}`;
		},
	},
};
