import { TEST_DRIVERS } from '../../../services/cloud-api/test/helpers/testDrivers.ts';
if(process.env.RG_TEST_TCP_PG!=='1') throw Error('P2-126 requires TCP PG');
(TEST_DRIVERS as string[]).splice(0,TEST_DRIVERS.length,'pg');
