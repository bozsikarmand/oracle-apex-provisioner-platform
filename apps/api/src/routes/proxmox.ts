import { Router, Request, Response } from 'express';
import { getProxmoxService } from '../services/proxmox.js';

export const proxmoxRouter: Router = Router();

/**
 * GET /api/proxmox/nodes
 * List all Proxmox nodes
 */
proxmoxRouter.get('/nodes', async (_req: Request, res: Response) => {
  try {
    const proxmoxService = getProxmoxService();
    const nodes = await proxmoxService.listNodes();

    res.json(nodes);
  } catch (error) {
    console.error('Failed to list Proxmox nodes:', error);
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to list nodes',
    });
  }
});

/**
 * GET /api/proxmox/vms
 * List all VMs in the Proxmox cluster
 */
proxmoxRouter.get('/vms', async (_req: Request, res: Response) => {
  try {
    const proxmoxService = getProxmoxService();
    const vms = await proxmoxService.listVMs();

    res.json(vms);
  } catch (error) {
    console.error('Failed to list Proxmox VMs:', error);
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to list VMs',
    });
  }
});

/**
 * GET /api/proxmox/vms/:vmid
 * Get VM details
 */
proxmoxRouter.get('/vms/:vmid', async (req: Request, res: Response) => {
  try {
    const vmid = parseInt(req.params.vmid as string);

    if (isNaN(vmid)) {
      res.status(400).json({ error: 'Invalid VM ID' });
      return;
    }

    const proxmoxService = getProxmoxService();
    const vm = await proxmoxService.getVMDetails(vmid);

    res.json(vm);
  } catch (error) {
    console.error('Failed to get VM details:', error);
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to get VM details',
    });
  }
});

/**
 * GET /api/proxmox/nodes/:node/vms
 * List VMs on a specific node
 */
proxmoxRouter.get('/nodes/:node/vms', async (req: Request, res: Response) => {
  try {
    const node = req.params.node as string;

    const proxmoxService = getProxmoxService();
    const vms = await proxmoxService.listVMsOnNode(node);

    res.json(vms);
  } catch (error) {
    console.error('Failed to list VMs on node:', error);
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to list VMs',
    });
  }
});

/**
 * POST /api/proxmox/vms/:vmid/start
 * Start a VM
 */
proxmoxRouter.post('/vms/:vmid/start', async (req: Request, res: Response) => {
  try {
    const vmid = parseInt(req.params.vmid as string);

    if (isNaN(vmid)) {
      res.status(400).json({ error: 'Invalid VM ID' });
      return;
    }

    const proxmoxService = getProxmoxService();
    const taskId = await proxmoxService.startVM(vmid);

    res.json({ success: true, taskId });
  } catch (error) {
    console.error('Failed to start VM:', error);
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to start VM',
    });
  }
});

/**
 * POST /api/proxmox/vms/:vmid/stop
 * Stop a VM (forceful)
 */
proxmoxRouter.post('/vms/:vmid/stop', async (req: Request, res: Response) => {
  try {
    const vmid = parseInt(req.params.vmid as string);

    if (isNaN(vmid)) {
      res.status(400).json({ error: 'Invalid VM ID' });
      return;
    }

    const proxmoxService = getProxmoxService();
    const taskId = await proxmoxService.stopVM(vmid);

    res.json({ success: true, taskId });
  } catch (error) {
    console.error('Failed to stop VM:', error);
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to stop VM',
    });
  }
});

/**
 * POST /api/proxmox/vms/:vmid/shutdown
 * Shutdown a VM (graceful)
 */
proxmoxRouter.post('/vms/:vmid/shutdown', async (req: Request, res: Response) => {
  try {
    const vmid = parseInt(req.params.vmid as string);

    if (isNaN(vmid)) {
      res.status(400).json({ error: 'Invalid VM ID' });
      return;
    }

    const proxmoxService = getProxmoxService();
    const taskId = await proxmoxService.shutdownVM(vmid);

    res.json({ success: true, taskId });
  } catch (error) {
    console.error('Failed to shutdown VM:', error);
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to shutdown VM',
    });
  }
});

/**
 * POST /api/proxmox/vms/:vmid/reboot
 * Reboot a VM
 */
proxmoxRouter.post('/vms/:vmid/reboot', async (req: Request, res: Response) => {
  try {
    const vmid = parseInt(req.params.vmid as string);

    if (isNaN(vmid)) {
      res.status(400).json({ error: 'Invalid VM ID' });
      return;
    }

    const proxmoxService = getProxmoxService();
    const taskId = await proxmoxService.rebootVM(vmid);

    res.json({ success: true, taskId });
  } catch (error) {
    console.error('Failed to reboot VM:', error);
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to reboot VM',
    });
  }
});
