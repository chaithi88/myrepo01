select version();
select inet_server_addr(), inet_server_port(), current_setting('data_directory'), current_setting('listen_addresses');
select rolname, rolsuper from pg_roles where rolname='rideguard';
